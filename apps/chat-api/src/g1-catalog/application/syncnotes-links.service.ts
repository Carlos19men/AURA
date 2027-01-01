import { Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import { AllowedDocumentMediaType, DocumentPurpose } from '../../documents/documents.constants.js';
import {
  GOOGLE_DOCS_HOST,
  LINK_FETCH_TIMEOUT_MS,
  LINK_MAX_REDIRECT_HOPS,
  LINK_MAX_RESPONSE_BYTES,
  NOTION_API_BASE_URL,
  NOTION_API_VERSION,
  NOTION_HEADER_VERSION,
  NOTION_MAX_DEPTH,
  NOTION_PAGE_SIZE,
  SyncnotesLinkError,
  SyncnotesLinkErrorCode,
  SyncnotesLinkProvider,
} from '../domain/syncnotes-link.constants.js';
import { G1ValidationBounds } from '../g1-catalog.constants.js';
import {
  buildLinkDocumentFileName,
  isAllowedGoogleRedirectHost,
  isHtmlBody,
  notionBlocksToMarkdown,
  parseSyncnotesLinkUrl,
  stripEmbeddedImages,
  type NotionBlock,
} from '../domain/syncnotes-link.parser.js';

export interface ImportLinkInput {
  user: AuthenticatedUser;
  url: unknown;
  notionToken?: unknown;
}

export interface ImportLinkResult {
  documentId: string;
  fileName: string;
}

interface NotionChildrenResponse {
  results?: NotionBlock[];
  has_more?: boolean;
  next_cursor?: string | null;
}

/** Fetches shared Google Docs or Notion pages via official endpoints and stores Markdown. */
@Injectable()
export class SyncnotesLinksService {
  constructor(private readonly documentsUseCase: DocumentsUseCase) {}

  async importFromLink(input: ImportLinkInput): Promise<ImportLinkResult> {
    const parsed = parseSyncnotesLinkUrl(input.url);
    const fetched =
      parsed.provider === SyncnotesLinkProvider.GOOGLE_DOCS
        ? await this.fetchGoogleDocMarkdown(parsed.id, parsed.tabId)
        : await this.fetchNotionPageMarkdown(parsed.id, input.notionToken);

    const firstLine = fetched.markdown.split('\n').find((line) => line.trim().length > 0) ?? null;
    const fileName = buildLinkDocumentFileName(firstLine, parsed.provider, parsed.id);
    const buffer = Buffer.from(fetched.markdown, 'utf8');
    if (buffer.length === 0) {
      throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_NOT_SHARED);
    }
    if (buffer.length < G1ValidationBounds.MIN_FILE_SIZE_BYTES) {
      throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_TOO_SHORT);
    }
    if (buffer.length > LINK_MAX_RESPONSE_BYTES) {
      throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_TOO_LARGE);
    }

    const stored = await this.documentsUseCase.uploadDocument({
      ownerId: input.user.userId,
      purpose: DocumentPurpose.STUDY,
      file: {
        originalname: fileName,
        mimetype: AllowedDocumentMediaType.MARKDOWN,
        size: buffer.length,
        buffer,
      },
    });
    return { documentId: stored.documentId, fileName: stored.fileName };
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LINK_FETCH_TIMEOUT_MS);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_UPSTREAM_TIMEOUT);
      }
      throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_UPSTREAM_ERROR);
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchGoogleDocMarkdown(
    docId: string,
    tabId?: string,
  ): Promise<{ markdown: string }> {
    let currentUrl = `https://${GOOGLE_DOCS_HOST}/document/d/${encodeURIComponent(docId)}/export?format=md${tabId ? `&tab=${tabId}` : ''}`;
    for (let hop = 0; hop <= LINK_MAX_REDIRECT_HOPS; hop += 1) {
      const response = await this.fetchWithTimeout(currentUrl, {
        method: 'GET',
        redirect: 'manual',
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_NOT_SHARED);
        }
        let nextUrl: URL;
        try {
          nextUrl = new URL(location, currentUrl);
        } catch {
          throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_NOT_SHARED);
        }
        if (nextUrl.protocol !== 'https:' || !isAllowedGoogleRedirectHost(nextUrl.hostname)) {
          throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_NOT_SHARED);
        }
        currentUrl = nextUrl.toString();
        continue;
      }

      if (response.status === 401 || response.status === 403 || response.status === 404) {
        throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_NOT_SHARED);
      }
      if (!response.ok) {
        throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_UPSTREAM_ERROR);
      }

      const contentType = response.headers.get('content-type') ?? '';
      const markdown = await response.text();
      if (markdown.length > LINK_MAX_RESPONSE_BYTES) {
        throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_TOO_LARGE);
      }
      if (isHtmlBody(contentType, markdown)) {
        throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_NOT_SHARED);
      }
      return { markdown: stripEmbeddedImages(markdown) };
    }
    throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_NOT_SHARED);
  }

  private async fetchNotionPageMarkdown(
    pageId: string,
    rawToken: unknown,
  ): Promise<{ markdown: string }> {
    const token = typeof rawToken === 'string' ? rawToken.trim() : '';
    if (token.length === 0) {
      throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_NOTION_TOKEN_REQUIRED);
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      [NOTION_HEADER_VERSION]: NOTION_API_VERSION,
      Accept: 'application/json',
    };

    const pageResp = await this.fetchWithTimeout(`${NOTION_API_BASE_URL}/pages/${pageId}`, {
      method: 'GET',
      headers,
      redirect: 'manual',
    });
    if (pageResp.status === 401 || pageResp.status === 403 || pageResp.status === 404) {
      throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_NOT_SHARED);
    }
    if (!pageResp.ok) {
      throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_UPSTREAM_ERROR);
    }

    const blocks = await this.fetchNotionBlocksRecursive(pageId, headers, 0);
    const markdown = notionBlocksToMarkdown(blocks);
    return { markdown };
  }

  private async fetchNotionBlocksRecursive(
    blockId: string,
    headers: Record<string, string>,
    depth: number,
  ): Promise<NotionBlock[]> {
    const allBlocks: NotionBlock[] = [];
    let cursor: string | undefined;

    do {
      const params = new URLSearchParams({ page_size: String(NOTION_PAGE_SIZE) });
      if (cursor) {
        params.set('start_cursor', cursor);
      }
      const url = `${NOTION_API_BASE_URL}/blocks/${blockId}/children?${params.toString()}`;
      const response = await this.fetchWithTimeout(url, {
        method: 'GET',
        headers,
        redirect: 'manual',
      });
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_NOT_SHARED);
      }
      if (!response.ok) {
        throw new SyncnotesLinkError(SyncnotesLinkErrorCode.LINK_UPSTREAM_ERROR);
      }
      const data = (await response.json()) as NotionChildrenResponse;
      const results = Array.isArray(data.results) ? data.results : [];
      for (const block of results) {
        if (block.has_children && depth < NOTION_MAX_DEPTH) {
          block.children = await this.fetchNotionBlocksRecursive(block.id, headers, depth + 1);
        }
        allBlocks.push(block);
      }
      cursor = data.has_more && typeof data.next_cursor === 'string' ? data.next_cursor : undefined;
    } while (cursor);

    return allBlocks;
  }
}
