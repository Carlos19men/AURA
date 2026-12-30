import { JobFailure } from '../../operations/model.js';
import { ProblemException } from '../../shared/problem.js';
import { checkDocument, referenceHeading, type DocumentReader, type Selection } from './reader.js';

// The platform binds Picker to an owner and a single document. Only its transport holds credentials.
interface Grant {
  owner: string;
  connectionId: string;
  externalDocumentId: string;
  expiresAt: number;
  signal: AbortSignal;
  get(url: string, init: RequestInit): Promise<Response>;
}
type Resolve = (owner: string, file: Readonly<Selection>, signal: AbortSignal) => Promise<Grant | null>;

const denied = () => new ProblemException('EXTERNAL_AUTHORIZATION_REQUIRED');
const unavailable = () => new ProblemException('DEPENDENCY_UNAVAILABLE');
const invalid = () => new JobFailure('INVALID_OR_INSUFFICIENT_INPUT');
const MAX_JSON_BYTES = 16 * 1024 * 1024; // Separate guard on the structured response, including styles.

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw invalid();
  return value;
}

function headingLevel(style: unknown) {
  if (style === 'TITLE') return 0;
  return typeof style === 'string' && /^HEADING_[1-6]$/.test(style) ? Number(style.at(-1)) : null;
}

function* paragraphs(content: unknown, depth = 0): Generator<{ text: string; level: number | null }> {
  if (depth > 32) throw invalid();
  for (const element of list(content)) {
    const block = record(element);
    if (block.paragraph) {
      // Formatting splits a marker or heading across runs, not across paragraphs.
      const { elements, paragraphStyle } = record(block.paragraph);
      const style = paragraphStyle && record(paragraphStyle).namedStyleType;
      const text = list(elements).map(item => {
        const { textRun } = record(item);
        if (textRun === undefined) return ' ';
        const { content } = record(textRun);
        if (typeof content !== 'string') throw invalid();
        return content;
      }).join('');
      yield { text, level: headingLevel(style) };
    } else if (block.table) {
      for (const row of list(record(block.table).tableRows)) {
        for (const cell of list(record(row).tableCells)) yield* paragraphs(record(cell).content, depth + 1);
      }
    } else if (!block.sectionBreak && !block.tableOfContents) {
      throw invalid();
    }
  }
}

function* tabs(items: unknown, depth = 0): Generator<ReturnType<typeof paragraphs>> {
  if (depth > 32) throw invalid();
  for (const item of list(items)) {
    const { documentTab, childTabs } = record(item);
    yield paragraphs(record(record(documentTab).body).content);
    if (childTabs !== undefined) yield* tabs(childTabs, depth + 1);
  }
}

function manuscript(payload: unknown, id: string) {
  const doc = record(payload);
  if (doc.documentId !== id) throw denied();
  if (!list(doc.tabs).length) throw invalid();
  const body: string[] = [];
  const bibliography: string[] = [];
  let characters = 0;
  for (const tab of tabs(doc.tabs)) {
    // Later tabs and sections must not end up in persistent raw references.
    let sectionLevel: number | null = null;
    for (const { text, level } of tab) {
      characters = checkDocument(text, characters);
      const lines = text.split(/\r\n?|\n|\v|\u2028|\u2029/);
      if (lines.at(-1) === '') lines.pop();
      if (sectionLevel !== null && level !== null) {
        if (!text.trim()) continue;
        // Preserve the appendix boundary from splitDocument even if its heading is nested.
        if (level <= sectionLevel || /^(?:anexos?|ap[eé]ndices?|appendix|appendices)\b/i.test(text.trim())) {
          sectionLevel = null;
        } else {
          if (lines.some(referenceHeading)) throw invalid();
          continue; // A subheading groups references but is not itself an entry.
        }
      }
      for (const line of lines) {
        if (referenceHeading(line)) {
          if (bibliography.length) throw invalid();
          // Without an outline level, any nonempty heading ends the section.
          sectionLevel = level ?? 6;
        }
        (sectionLevel !== null ? bibliography : body).push(line);
      }
    }
  }
  const text = body.concat(bibliography).join('\n');
  checkDocument(text);
  return text;
}

async function decode(response: Response, signal: AbortSignal) {
  if ([401, 403, 404].includes(response.status)) throw denied();
  if (response.status !== 200 || response.redirected) throw unavailable();
  if (!response.body || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) throw invalid();
  if (Number(response.headers.get('content-length')) > MAX_JSON_BYTES) throw new JobFailure('DOCUMENT_TOO_LARGE');
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0;
    let json = '';
    while (true) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_JSON_BYTES) throw new JobFailure('DOCUMENT_TOO_LARGE');
      json += decoder.decode(value, { stream: true });
    }
    return JSON.parse(json + decoder.decode()) as unknown;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

// Cancellation also ends the wait when the injected transport ignores the signal.
async function untilAbort<T>(signal: AbortSignal, run: () => Promise<T>) {
  signal.throwIfAborted();
  let abort: () => void;
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(unavailable());
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([run(), stopped]);
  } finally {
    signal.removeEventListener('abort', abort!);
  }
}

export class GoogleDocuments implements DocumentReader {
  constructor(private readonly resolve: Resolve) {}

  private async access(owner: string, file: Selection) {
    if (!owner.trim() || file.kind !== 'google_docs' ||
        typeof file.connectionId !== 'string' || !/^[\w.:-]{1,128}$/.test(file.connectionId) ||
        typeof file.externalDocumentId !== 'string' || !/^[\w-]{1,128}$/.test(file.externalDocumentId)) throw denied();
    const timeout = AbortSignal.timeout(5000);
    const grant = await untilAbort(timeout, () => this.resolve(owner, { ...file }, timeout)).catch(() => { throw unavailable(); });
    if (!grant || grant.owner !== owner || grant.connectionId !== file.connectionId ||
        grant.externalDocumentId !== file.externalDocumentId || grant.signal.aborted ||
        !Number.isFinite(grant.expiresAt) || grant.expiresAt <= Date.now()) throw denied();
    return grant;
  }

  async authorize(owner: string, file: Selection) {
    await this.access(owner, file);
  }

  async read(owner: string, file: Selection) {
    const grant = await this.access(owner, file);
    const id = grant.externalDocumentId;
    const url = 'https://docs.googleapis.com/v1/documents/' + id +
      '?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS&fields=documentId,tabs';
    const timeout = AbortSignal.timeout(Math.max(0, Math.min(15_000, grant.expiresAt - Date.now())));
    const signal = AbortSignal.any([grant.signal, timeout]);
    try {
      return await untilAbort(signal, async () => {
        const response = await grant.get(url, { method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store', signal });
        try {
          signal.throwIfAborted();
          const text = manuscript(await decode(response, signal), id);
          if (grant.signal.aborted || grant.expiresAt <= Date.now()) throw denied();
          return text;
        } finally {
          void response.body?.cancel().catch(() => undefined);
        }
      });
    } catch (error) {
      if (grant.signal.aborted || grant.expiresAt <= Date.now()) throw denied();
      if (error instanceof JobFailure) throw new JobFailure(error.code);
      if (error instanceof ProblemException && error.code === 'EXTERNAL_AUTHORIZATION_REQUIRED') throw denied();
      throw unavailable();
    }
  }
}
