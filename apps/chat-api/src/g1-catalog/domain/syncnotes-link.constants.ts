import { HttpStatus } from '@nestjs/common';

/** Route prefix for registering external study links as private Markdown documents. */
export const G1_SYNCNOTES_LINKS_ROUTE_PREFIX = 'g1/syncnotes/links';

/** Allowed external study link providers. */
export const SyncnotesLinkProvider = {
  GOOGLE_DOCS: 'google_docs',
  NOTION: 'notion',
} as const;

export type SyncnotesLinkProvider =
  (typeof SyncnotesLinkProvider)[keyof typeof SyncnotesLinkProvider];

/** Fixed host constants used to construct outbound requests without trusting user URLs. */
export const GOOGLE_DOCS_HOST = 'docs.google.com';
export const GOOGLE_USERCONTENT_HOST_SUFFIX = '.googleusercontent.com';
/** Notion serves workspace pages on both its old and new domains. */
export const NOTION_HOSTS: readonly string[] = [
  'www.notion.so',
  'notion.so',
  'app.notion.com',
  'www.notion.com',
  'notion.com',
];
export const NOTION_SITE_HOST_SUFFIX = '.notion.site';
export const NOTION_API_HOST = 'api.notion.com';
export const NOTION_API_BASE_URL = `https://${NOTION_API_HOST}/v1`;
export const NOTION_API_VERSION = '2022-06-28';
export const NOTION_HEADER_VERSION = 'Notion-Version';
export const NOTION_PAGE_SIZE = 100;
export const NOTION_MAX_DEPTH = 3;

/** Operational limits for outbound link fetching. */
export const LINK_FETCH_TIMEOUT_MS = 10_000;
export const LINK_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
export const LINK_MAX_REDIRECT_HOPS = 5;
export const LINK_MAX_TITLE_LENGTH = 80;

/** Machine-readable error codes emitted by SyncNotes link registration endpoints. */
export const SyncnotesLinkErrorCode = {
  LINK_INVALID_URL: 'LINK_INVALID_URL',
  LINK_NOTION_TOKEN_REQUIRED: 'LINK_NOTION_TOKEN_REQUIRED',
  LINK_NOT_SHARED: 'LINK_NOT_SHARED',
  LINK_TOO_LARGE: 'LINK_TOO_LARGE',
  LINK_TOO_SHORT: 'LINK_TOO_SHORT',
  LINK_UPSTREAM_TIMEOUT: 'LINK_UPSTREAM_TIMEOUT',
  LINK_UPSTREAM_ERROR: 'LINK_UPSTREAM_ERROR',
} as const;

export type SyncnotesLinkErrorCode =
  (typeof SyncnotesLinkErrorCode)[keyof typeof SyncnotesLinkErrorCode];

/** Human-readable error messages paired with {@link SyncnotesLinkErrorCode}. */
export const SYNCNOTES_LINK_ERROR_MESSAGES: Record<SyncnotesLinkErrorCode, string> = {
  [SyncnotesLinkErrorCode.LINK_INVALID_URL]:
    'Only valid HTTPS Google Docs or Notion page URLs are supported.',
  [SyncnotesLinkErrorCode.LINK_NOTION_TOKEN_REQUIRED]:
    'A Notion integration token is required to import a Notion page.',
  [SyncnotesLinkErrorCode.LINK_NOT_SHARED]:
    'The document is not shared for reading or is not accessible with the provided credentials.',
  [SyncnotesLinkErrorCode.LINK_TOO_SHORT]: 'The linked document has less than 1 KB of text.',
  [SyncnotesLinkErrorCode.LINK_TOO_LARGE]: 'The linked document exceeds the maximum allowed size.',
  [SyncnotesLinkErrorCode.LINK_UPSTREAM_TIMEOUT]: 'Fetching the linked document timed out.',
  [SyncnotesLinkErrorCode.LINK_UPSTREAM_ERROR]:
    'Could not retrieve the linked document from the provider.',
};

/** Default HTTP status codes mapped to each SyncNotes link error code. */
export const SYNCNOTES_LINK_ERROR_HTTP_STATUS: Record<SyncnotesLinkErrorCode, number> = {
  [SyncnotesLinkErrorCode.LINK_INVALID_URL]: HttpStatus.BAD_REQUEST,
  [SyncnotesLinkErrorCode.LINK_NOTION_TOKEN_REQUIRED]: HttpStatus.BAD_REQUEST,
  [SyncnotesLinkErrorCode.LINK_NOT_SHARED]: HttpStatus.UNPROCESSABLE_ENTITY,
  [SyncnotesLinkErrorCode.LINK_TOO_LARGE]: HttpStatus.PAYLOAD_TOO_LARGE,
  [SyncnotesLinkErrorCode.LINK_TOO_SHORT]: HttpStatus.UNPROCESSABLE_ENTITY,
  [SyncnotesLinkErrorCode.LINK_UPSTREAM_TIMEOUT]: HttpStatus.GATEWAY_TIMEOUT,
  [SyncnotesLinkErrorCode.LINK_UPSTREAM_ERROR]: HttpStatus.BAD_GATEWAY,
};

/** Domain error raised during link validation or fetching. */
export class SyncnotesLinkError extends Error {
  readonly code: SyncnotesLinkErrorCode;
  readonly httpStatus: number;

  constructor(code: SyncnotesLinkErrorCode, message?: string) {
    super(message ?? SYNCNOTES_LINK_ERROR_MESSAGES[code]);
    this.name = 'SyncnotesLinkError';
    this.code = code;
    this.httpStatus = SYNCNOTES_LINK_ERROR_HTTP_STATUS[code];
  }
}
