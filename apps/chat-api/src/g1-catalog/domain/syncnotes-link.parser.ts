import {
  GOOGLE_DOCS_HOST,
  GOOGLE_USERCONTENT_HOST_SUFFIX,
  LINK_MAX_TITLE_LENGTH,
  NOTION_SITE_HOST_SUFFIX,
  NOTION_HOSTS,
  SyncnotesLinkError,
  SyncnotesLinkErrorCode,
  SyncnotesLinkProvider,
} from './syncnotes-link.constants.js';

const GOOGLE_DOC_PATH_PATTERN = /^\/document\/d\/([A-Za-z0-9_-]{10,128})(?:\/|$)/;
const NOTION_HEX_ID_PATTERN =
  /([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const GOOGLE_TAB_ID_PATTERN = /^t\.[a-z0-9]{1,64}$/;
const EMBEDDED_IMAGE_PATTERN = /^\[[^\]\n]+\]: <data:[^>\n]*>[ \t]*$|!\[[^\]\n]*\]\[[^\]\n]*\]/gm;
const COMBINING_MARKS_PATTERN = /\p{M}+/gu;
const SAFE_FILENAME_CHARS_PATTERN = /[^a-zA-Z0-9._-]+/g;

export interface ParsedSyncnotesLink {
  provider: SyncnotesLinkProvider;
  id: string;
  /** Google Docs tab the link points to; only that tab is imported. */
  tabId?: string;
}

export interface NotionRichTextItem {
  plain_text?: string;
}

export interface NotionBlock {
  id: string;
  type: string;
  has_children?: boolean;
  children?: NotionBlock[];
  [key: string]: unknown;
}

function normalizeNotionId(rawId: string): string {
  const hex = rawId.replace(/-/g, '').toLowerCase();
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

/**
 * Parses and strictly validates an external study link URL.
 * Rejects non-HTTPS schemes, embedded credentials, unknown hosts, and look-alikes.
 */
export function parseSyncnotesLinkUrl(rawUrl: unknown): ParsedSyncnotesLink {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_INVALID_URL);
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_INVALID_URL);
  }

  if (parsed.protocol !== 'https:' || parsed.username.length > 0 || parsed.password.length > 0) {
    throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_INVALID_URL);
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname === GOOGLE_DOCS_HOST) {
    const match = GOOGLE_DOC_PATH_PATTERN.exec(parsed.pathname);
    if (!match) {
      throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_INVALID_URL);
    }
    const tabId = parsed.searchParams.get('tab') ?? '';
    return {
      provider: SyncnotesLinkProvider.GOOGLE_DOCS,
      id: match[1],
      ...(GOOGLE_TAB_ID_PATTERN.test(tabId) ? { tabId } : {}),
    };
  }

  const isNotionHost =
    NOTION_HOSTS.includes(hostname) ||
    (hostname.endsWith(NOTION_SITE_HOST_SUFFIX) &&
      hostname.length > NOTION_SITE_HOST_SUFFIX.length);
  if (isNotionHost) {
    const trimmedPath = parsed.pathname.replace(/\/+$/, '');
    const lastSegment = trimmedPath.split('/').pop() ?? '';
    const match = NOTION_HEX_ID_PATTERN.exec(lastSegment);
    if (!match) {
      throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_INVALID_URL);
    }
    return {
      provider: SyncnotesLinkProvider.NOTION,
      id: normalizeNotionId(match[1]),
    };
  }

  throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_INVALID_URL);
}

/** Allows redirects only to Google Docs or `*.googleusercontent.com`. */
export function isAllowedGoogleRedirectHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === GOOGLE_DOCS_HOST ||
    (lower.endsWith(GOOGLE_USERCONTENT_HOST_SUFFIX) &&
      lower.length > GOOGLE_USERCONTENT_HOST_SUFFIX.length)
  );
}

/** Detects whether a fetched body is an HTML page (e.g. Google sign-in interstitial). */
export function isHtmlBody(contentType: string, body: string): boolean {
  const lowerType = contentType.toLowerCase();
  if (lowerType.includes('text/html')) {
    return true;
  }
  const trimmed = body.trimStart().slice(0, 128).toLowerCase();
  return trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html');
}

function extractRichText(value: unknown): string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return '';
  }
  const items = (value as { rich_text?: unknown }).rich_text;
  if (!Array.isArray(items)) {
    return '';
  }
  return items
    .map((item) => {
      if (typeof item === 'object' && item !== null && 'plain_text' in item) {
        const text = (item as NotionRichTextItem).plain_text;
        return typeof text === 'string' ? text : '';
      }
      return '';
    })
    .join('');
}

function formatSingleNotionBlock(block: NotionBlock, indent: string): string | null {
  const payload = block[block.type];
  switch (block.type) {
    case 'heading_1':
      return `${indent}# ${extractRichText(payload)}`;
    case 'heading_2':
      return `${indent}## ${extractRichText(payload)}`;
    case 'heading_3':
      return `${indent}### ${extractRichText(payload)}`;
    case 'paragraph':
      return `${indent}${extractRichText(payload)}`;
    case 'bulleted_list_item':
      return `${indent}- ${extractRichText(payload)}`;
    case 'numbered_list_item':
      return `${indent}1. ${extractRichText(payload)}`;
    case 'to_do': {
      const checked =
        typeof payload === 'object' && payload !== null && 'checked' in payload
          ? Boolean((payload as { checked?: unknown }).checked)
          : false;
      return `${indent}- [${checked ? 'x' : ' '}] ${extractRichText(payload)}`;
    }
    case 'quote':
    case 'callout':
      return `${indent}> ${extractRichText(payload)}`;
    case 'divider':
      return `${indent}---`;
    case 'code': {
      const language =
        typeof payload === 'object' && payload !== null && 'language' in payload
          ? String((payload as { language?: unknown }).language ?? '').trim()
          : '';
      const langTag = language === 'plain text' ? '' : language;
      return `${indent}\`\`\`${langTag}\n${extractRichText(payload)}\n${indent}\`\`\``;
    }
    case 'equation': {
      const expression =
        typeof payload === 'object' && payload !== null && 'expression' in payload
          ? String((payload as { expression?: unknown }).expression ?? '').trim()
          : '';
      return `${indent}$$\n${expression}\n${indent}$$`;
    }
    default:
      return null;
  }
}

/** Converts a tree of Notion API blocks into Markdown. */
export function notionBlocksToMarkdown(blocks: readonly NotionBlock[], depth = 0): string {
  const indent = '  '.repeat(depth);
  const lines: string[] = [];
  for (const block of blocks) {
    const rendered = formatSingleNotionBlock(block, indent);
    if (rendered !== null && rendered.trim().length > 0) {
      lines.push(rendered);
    }
    if (Array.isArray(block.children) && block.children.length > 0) {
      const childMd = notionBlocksToMarkdown(block.children, depth + 1);
      if (childMd.length > 0) {
        lines.push(childMd);
      }
    }
  }
  return lines.join('\n\n');
}

/** Removes the base64 images Google Docs inlines in its Markdown export. */
export function stripEmbeddedImages(markdown: string): string {
  return markdown.replace(EMBEDDED_IMAGE_PATTERN, '').trim();
}

/** Builds a safe `.md` filename for a linked document. */
export function buildLinkDocumentFileName(
  title: string | null,
  provider: SyncnotesLinkProvider,
  id: string,
): string {
  const rawBase = title && title.trim().length > 0 ? title.trim() : `${provider}-${id.slice(0, 8)}`;
  const sanitized = rawBase
    .normalize('NFD')
    .replace(COMBINING_MARKS_PATTERN, '')
    .replace(SAFE_FILENAME_CHARS_PATTERN, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, LINK_MAX_TITLE_LENGTH);
  const baseName = sanitized.length > 0 ? sanitized : `${provider}-document`;
  return `${baseName}.md`;
}
