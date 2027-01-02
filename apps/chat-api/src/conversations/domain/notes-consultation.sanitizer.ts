import { UNSAFE_URL_SCHEME_PATTERN } from '../../g1-catalog/g1-catalog.constants.js';
import type { ConversationMessage, MessageCitation } from './conversations.types.js';

const EXTRA_UNSAFE_URL_SCHEME_PATTERN = /^vbscript:/i;

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readOptionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readOptionalPositiveInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    return undefined;
  }
  return value;
}

/** Validates that a citation URL is either a safe relative path or a credential-free http(s) URL. */
export function isSafeCitationUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (
    trimmed.length === 0 ||
    hasControlCharacter(trimmed) ||
    trimmed.includes('<') ||
    trimmed.includes('>') ||
    trimmed.includes('"') ||
    trimmed.includes("'")
  ) {
    return false;
  }

  if (UNSAFE_URL_SCHEME_PATTERN.test(trimmed) || EXTRA_UNSAFE_URL_SCHEME_PATTERN.test(trimmed)) {
    return false;
  }

  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.startsWith('/\\');
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/** Extracts and sanitizes only allowlisted citation fields without HTML generation or tokens. */
export function sanitizeCitation(raw: unknown): MessageCitation | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const materialId = readOptionalTrimmedString(raw.materialId);
  const title = readOptionalTrimmedString(raw.title);
  if (!materialId && !title) {
    return null;
  }

  const resolvedMaterialId = materialId ?? title!;
  const resolvedTitle = title ?? materialId!;

  const fragmentId = readOptionalTrimmedString(raw.fragmentId);
  const blockId = readOptionalTrimmedString(raw.blockId);
  const versionId = readOptionalTrimmedString(raw.versionId);
  const versionNumber = readOptionalPositiveInt(raw.versionNumber);
  const subjectId = readOptionalTrimmedString(raw.subjectId);
  const periodId = readOptionalTrimmedString(raw.periodId);
  const locator = readOptionalTrimmedString(raw.locator);
  const excerpt = readOptionalTrimmedString(raw.excerpt);

  let documentId: string | null | undefined;
  if (raw.documentId === null) {
    documentId = null;
  } else {
    documentId = readOptionalTrimmedString(raw.documentId);
  }

  let contributorName: string | null | undefined;
  if (raw.contributorName === null) {
    contributorName = null;
  } else {
    contributorName = readOptionalTrimmedString(raw.contributorName);
  }

  const rawUrl = readOptionalTrimmedString(raw.url);
  const url = rawUrl && isSafeCitationUrl(rawUrl) ? rawUrl : undefined;

  return {
    materialId: resolvedMaterialId,
    ...(fragmentId !== undefined ? { fragmentId } : {}),
    ...(blockId !== undefined ? { blockId } : {}),
    ...(versionId !== undefined ? { versionId } : {}),
    ...(versionNumber !== undefined ? { versionNumber } : {}),
    title: resolvedTitle,
    ...(subjectId !== undefined ? { subjectId } : {}),
    ...(periodId !== undefined ? { periodId } : {}),
    ...(locator !== undefined ? { locator } : {}),
    ...(excerpt !== undefined ? { excerpt } : {}),
    ...(documentId !== undefined ? { documentId } : {}),
    ...(contributorName !== undefined ? { contributorName } : {}),
    ...(url !== undefined ? { url } : {}),
  };
}

/** Sanitizes an upstream or stored citations array into allowlisted MessageCitation entries. */
export function sanitizeCitations(raw: unknown): MessageCitation[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const sanitized: MessageCitation[] = [];
  for (const entry of raw) {
    const clean = sanitizeCitation(entry);
    if (clean) {
      sanitized.push(clean);
    }
  }
  return sanitized;
}

/** Sanitizes an upstream or stored limitations array into non-empty trimmed strings. */
export function sanitizeLimitations(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const sanitized: string[] = [];
  for (const entry of raw) {
    const clean = readOptionalTrimmedString(entry);
    if (clean) {
      sanitized.push(clean);
    }
  }
  return sanitized;
}

/** Sanitized structured payload extracted from SyncNotes consultNotes response. */
export interface SanitizedNotesConsultationOutput {
  answerStatus: string;
  answer: string;
  citations: MessageCitation[];
  limitations: string[];
}

/** Sanitizes the validated G1 SyncNotes consultation payload for safe persistence. */
export function sanitizeNotesConsultationOutput(
  payload: Record<string, unknown>,
): SanitizedNotesConsultationOutput {
  const answerStatus = readOptionalTrimmedString(payload.answerStatus) ?? '';
  const answer = readOptionalTrimmedString(payload.answer) ?? '';
  const citations = sanitizeCitations(payload.citations);
  const limitations = sanitizeLimitations(payload.limitations);

  return {
    answerStatus,
    answer,
    citations,
    limitations,
  };
}

/** Parses persisted JSON citations from Prisma into typed MessageCitation[] or null. */
export function normalizeStoredCitations(raw: unknown): MessageCitation[] | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (!Array.isArray(raw)) {
    return null;
  }
  return sanitizeCitations(raw);
}

/** Parses persisted JSON limitations from Prisma into string[] or null. */
export function normalizeStoredLimitations(raw: unknown): string[] | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (!Array.isArray(raw)) {
    return null;
  }
  return sanitizeLimitations(raw);
}

/** Ensures nullable consultation fields are explicitly present on serialized messages. */
export function normalizeConversationMessage(message: ConversationMessage): ConversationMessage {
  return {
    ...message,
    answerStatus: message.answerStatus ?? null,
    citations: message.citations ?? null,
    limitations: message.limitations ?? null,
  };
}
