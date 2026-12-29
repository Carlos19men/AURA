import { parseMarc } from './marc.js';

export const MAX_MARC_BYTES = 2_000_000;
const origin = 'https://sib.ucab.edu.ve';
const marcMime = 'application/marcxml+xml';
type Route = 'export' | 'rest';
type Source = { source: Route; status: 200; mime: string } | { source: 'file'; status: null; mime: null };

export class SibError extends Error {
  constructor(code: string, readonly status?: number, readonly retryAfterSeconds?: number) {
    super(code);
  }
}

function validId(id: string) {
  return typeof id === 'string' && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));
}

function preview(bytes: Uint8Array, biblioId: string, documentId: string | null, source: Source) {
  if (bytes.byteLength > MAX_MARC_BYTES) throw new SibError('SIB_SIZE');
  let parsed: ReturnType<typeof parseMarc>;
  try {
    parsed = parseMarc(bytes, biblioId);
  } catch {
    throw new SibError('SIB_INVALID_RECORD');
  }
  const { record, kind, callNumber, sha256, ...review } = parsed;
  if (source.source !== 'file' && review.sourceId !== biblioId) throw new SibError('SIB_INVALID_RECORD');
  const canonicalUrl = origin + '/cgi-bin/koha/opac-detail.pl?biblionumber=' + biblioId;
  return {
    recordId: 'sib-' + biblioId,
    draft: {
      expectedVersion: 0, kind, record, callNumber, state: 'active',
      provenance: { kind: 'library_export', documentId, note: canonicalUrl },
      validationScope: 'project_review',
    } as const,
    evidence: {
      ...source, biblioId, canonicalUrl, retrievedAt: new Date().toISOString(),
      sha256,
    },
    review,
  };
}

export function previewFile(bytes: Uint8Array, biblioId: string, documentId: string) {
  if (!validId(biblioId)) throw new SibError('SIB_UNKNOWN_ID');
  if (typeof documentId !== 'string' || !documentId.trim() || documentId.length > 128) {
    throw new SibError('SIB_DOCUMENT_ID');
  }
  return preview(bytes, biblioId, documentId, { source: 'file', status: null, mime: null });
}

function retrySeconds(value: string | null) {
  if (!value) return 60;
  if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value))) return Number(value);
  const target = Date.parse(value);
  return Number.isFinite(target) ? Math.max(0, Math.ceil((target - Date.now()) / 1000)) : 60;
}

function checkMime(route: Route, headers: Headers) {
  const mime = (headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (mime === marcMime) return mime;
  if (route === 'export') {
    if (mime === 'application/xml' || mime === 'text/xml' || mime === 'application/marcxml') return mime;
    if (mime === 'application/octet-stream' && /^attachment(?:\s*;|$)/i.test(headers.get('content-disposition') ?? '')) {
      return mime;
    }
  }
  throw new SibError('SIB_MIME');
}

async function readBounded(response: Response) {
  if (Number(response.headers.get('content-length')) > MAX_MARC_BYTES) throw new SibError('SIB_SIZE');
  if (!response.body) throw new SibError('SIB_INVALID_RECORD');
  const reader = response.body.getReader();
  const buffer = new Uint8Array(MAX_MARC_BYTES);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return buffer.subarray(0, size);
      if (size + value.length > buffer.length) throw new SibError('SIB_SIZE');
      buffer.set(value, size);
      size += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}

// For individual, pre-approved records only. No background sync or automatic fallback.
export class SibProvider {
  private readonly route?: Route;
  private readonly knownIds: Set<string>;
  private retryAt = 0;

  constructor(config?: { route: Route; knownIds: readonly string[] }, private readonly request: typeof fetch = fetch) {
    this.route = config?.route;
    this.knownIds = new Set(Array.isArray(config?.knownIds) ? config.knownIds : []);
  }

  async getById(biblioId: string) {
    const route = this.route;
    if (route !== 'export' && route !== 'rest') throw new SibError('SIB_DISABLED');
    if (!validId(biblioId) || !this.knownIds.has(biblioId)) throw new SibError('SIB_UNKNOWN_ID');
    const remaining = this.retryAt - Date.now();
    if (remaining > 0) throw new SibError('SIB_RATE_LIMITED', 429, Math.ceil(remaining / 1000));
    const path = route === 'rest'
      ? '/api/v1/public/biblios/' + biblioId
      : '/cgi-bin/koha/opac-export.pl?op=export&bib=' + biblioId + '&format=marcxml';
    let response: Response | undefined;
    try {
      response = await this.request(origin + path, {
        method: 'GET', redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(15_000),
        headers: { Accept: route === 'rest' ? marcMime : 'application/xml, text/xml, application/marcxml+xml, application/octet-stream' },
      });
      const { status, headers } = response;
      if (status === 429) {
        const delay = retrySeconds(headers.get('retry-after'));
        this.retryAt = Math.max(this.retryAt, Date.now() + delay * 1000);
        throw new SibError('SIB_RATE_LIMITED', status, delay);
      }
      if (status === 401 || status === 403) throw new SibError('SIB_DENIED', status);
      if (status === 404) throw new SibError('SIB_NOT_RETRIEVABLE', status);
      if (status === 406) throw new SibError('SIB_REPRESENTATION', status);
      if (status >= 300 && status < 400) throw new SibError('SIB_REDIRECT', status);
      if (status !== 200) throw new SibError('SIB_UNAVAILABLE', status);
      const mime = checkMime(route, headers);
      const bytes = await readBounded(response);
      return preview(bytes, biblioId, null, { source: route, status, mime });
    } catch (error) {
      if (error instanceof SibError) throw error;
      throw new SibError('SIB_UNAVAILABLE');
    } finally {
      void response?.body?.cancel().catch(() => undefined);
    }
  }
}
