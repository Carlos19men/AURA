import { MAX_GEMINI_MAX_OUTPUT_TOKENS } from '../../common/constants/app.constants.js';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import { AllowedDocumentMediaType, DocumentPurpose } from '../../documents/documents.constants.js';
import type { LlmProviderPort } from '../../providers/application/llm-provider.port.js';
import { LlmProviderError, LlmRole } from '../../providers/domain/llm-provider.types.js';
import { LLM_PROVIDER } from '../../providers/providers.constants.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  chunkNotionBlocks,
  markdownToNotionBlocks,
  splitRichText,
} from '../domain/markdown-to-notion.js';
import {
  NOTION_PUBLISH_TIMEOUT_MS,
  STUDY_GUIDE_DEFAULT_TITLE,
  STUDY_GUIDE_MARKDOWN_EXTENSION,
  STUDY_GUIDE_MAX_MATERIALS,
  STUDY_GUIDE_MAX_TITLE_LENGTH,
  STUDY_GUIDE_MAX_TOTAL_CHARS,
  STUDY_GUIDE_MIN_MATERIALS,
  STUDY_GUIDE_RETENTION_DAYS,
  STUDY_GUIDE_SYSTEM_PROMPT,
  STUDY_GUIDE_TEMPERATURE,
  StudyGuideError,
  StudyGuideErrorCode,
} from '../domain/study-guide.constants.js';
import {
  NOTION_API_BASE_URL,
  NOTION_API_VERSION,
  NOTION_HEADER_VERSION,
  SyncnotesLinkError,
  SyncnotesLinkProvider,
} from '../domain/syncnotes-link.constants.js';
import { parseSyncnotesLinkUrl } from '../domain/syncnotes-link.parser.js';
import { G1CallerContext, G1OperationId } from '../g1-catalog.constants.js';
import { G1CatalogExecutorService } from './g1-catalog-executor.service.js';

export interface StudyGuideSource {
  materialId: string;
  title: string;
  contributorName: string | null;
}

export interface GenerateStudyGuideInput {
  user: AuthenticatedUser;
  materialIds: unknown;
  title?: unknown;
}

export interface GenerateStudyGuideResult {
  documentId: string;
  fileName: string;
  markdown: string;
  truncated: boolean;
  sources: StudyGuideSource[];
}

/** Guide saved as a private Markdown document of its owner. */
export interface SavedStudyGuide {
  documentId: string;
  fileName: string;
  createdAt: Date;
}

export interface PublishStudyGuideNotionInput {
  user: AuthenticatedUser;
  documentId: unknown;
  parentPageUrl: unknown;
  notionToken: unknown;
}

export interface PublishStudyGuideNotionResult {
  pageUrl: string;
}

interface NotionPageCreateResponse {
  id?: string;
  url?: string;
}

function normalizeMaterialIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_INVALID_MATERIALS);
  }
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string' || item.trim().length === 0) {
      throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_INVALID_MATERIALS);
    }
    unique.add(item.trim());
  }
  const ids = [...unique];
  if (ids.length < STUDY_GUIDE_MIN_MATERIALS || ids.length > STUDY_GUIDE_MAX_MATERIALS) {
    throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_INVALID_MATERIALS);
  }
  return ids;
}

function normalizeTitle(raw: unknown): string {
  if (typeof raw !== 'string') {
    return STUDY_GUIDE_DEFAULT_TITLE;
  }
  const trimmed = raw.trim().slice(0, STUDY_GUIDE_MAX_TITLE_LENGTH);
  return trimmed.length > 0 ? trimmed : STUDY_GUIDE_DEFAULT_TITLE;
}

function buildSafeFileName(title: string): string {
  const safeTitle = title
    .replace(/[^\p{L}\p{M}\p{N} _-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = safeTitle || STUDY_GUIDE_DEFAULT_TITLE;
  return `${base}${STUDY_GUIDE_MARKDOWN_EXTENSION}`;
}

/** Grupo 1 returns the material content as ordered blocks. */
function extractMaterialText(data: Record<string, unknown>): string {
  const blocks = Array.isArray(data.blocks) ? (data.blocks as Array<{ text?: unknown }>) : [];
  return blocks
    .map((block) => (typeof block?.text === 'string' ? block.text : ''))
    .filter((text) => text.length > 0)
    .join('\n\n');
}

function extractStringField(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Generates consolidated Spanish Markdown study guides from SyncNotes materials
 * and publishes owned Markdown guides to Notion via the official API.
 */
@Injectable()
export class StudyGuidesService {
  constructor(
    private readonly g1CatalogExecutor: G1CatalogExecutorService,
    private readonly documentsUseCase: DocumentsUseCase,
    @Inject(LLM_PROVIDER)
    private readonly llmProvider: LlmProviderPort,
  ) {}

  /** Lists the guides the user generated, newest first. */
  async listStudyGuides(ownerId: string): Promise<SavedStudyGuide[]> {
    const documents = await this.documentsUseCase.listDocumentsByPurpose(
      ownerId,
      DocumentPurpose.STUDY_GUIDE,
    );
    return documents.map(({ documentId, fileName, createdAt }) => ({
      documentId,
      fileName,
      createdAt,
    }));
  }

  /** Reads authorized materials, generates a study guide, and saves it privately. */
  async generateStudyGuide(input: GenerateStudyGuideInput): Promise<GenerateStudyGuideResult> {
    const materialIds = normalizeMaterialIds(input.materialIds);
    const title = normalizeTitle(input.title);

    const sources: StudyGuideSource[] = [];
    const sections: string[] = [];
    let totalChars = 0;
    let truncated = false;

    for (const materialId of materialIds) {
      const data = await this.fetchMaterialContent(materialId, input.user);
      const sourceTitle = extractStringField(data, 'title') ?? materialId;
      const contributorName = extractStringField(data, 'contributorName');
      const rawText = extractMaterialText(data).trim();
      sources.push({ materialId, title: sourceTitle, contributorName });

      if (rawText.length === 0 || truncated) {
        if (totalChars >= STUDY_GUIDE_MAX_TOTAL_CHARS) {
          truncated = true;
        }
        continue;
      }

      const remaining = STUDY_GUIDE_MAX_TOTAL_CHARS - totalChars;
      const slice = rawText.length > remaining ? rawText.slice(0, remaining) : rawText;
      if (rawText.length > remaining) {
        truncated = true;
      }
      totalChars += slice.length;

      const attribution = contributorName ? `${sourceTitle} (${contributorName})` : sourceTitle;
      sections.push(`--- NOTE: ${attribution} ---\n${slice}`);
    }

    if (sections.length === 0) {
      throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_EMPTY_CONTENT);
    }

    const userPrompt = `Title: ${title}\n\n${sections.join('\n\n')}`;
    const markdown = await this.generateMarkdown(userPrompt);
    const buffer = Buffer.from(markdown, 'utf8');
    const stored = await this.documentsUseCase.uploadDocument({
      ownerId: input.user.userId,
      purpose: DocumentPurpose.STUDY_GUIDE,
      retentionDays: STUDY_GUIDE_RETENTION_DAYS,
      file: {
        originalname: buildSafeFileName(title),
        mimetype: AllowedDocumentMediaType.MARKDOWN,
        size: buffer.length,
        buffer,
      },
    });

    return {
      documentId: stored.documentId,
      fileName: stored.fileName,
      markdown,
      truncated,
      sources,
    };
  }

  /** Publishes the caller's own Markdown study guide document as a child Notion page. */
  async publishToNotion(
    input: PublishStudyGuideNotionInput,
  ): Promise<PublishStudyGuideNotionResult> {
    const token = typeof input.notionToken === 'string' ? input.notionToken.trim() : '';
    if (token.length === 0) {
      throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_NOTION_TOKEN_REQUIRED);
    }

    const parentPageId = this.parseNotionParentPageId(input.parentPageUrl);
    const documentId = typeof input.documentId === 'string' ? input.documentId.trim() : '';
    if (documentId.length === 0) {
      throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_DOCUMENT_NOT_FOUND);
    }

    const doc = await this.loadOwnedMarkdownDocument(documentId, input.user.userId);
    const markdown = doc.buffer.toString('utf8');
    const blocks = markdownToNotionBlocks(markdown);
    const chunks = chunkNotionBlocks(blocks);
    const pageTitle = doc.fileName.replace(/\.md$/i, '') || STUDY_GUIDE_DEFAULT_TITLE;

    const headers = {
      Authorization: `Bearer ${token}`,
      [NOTION_HEADER_VERSION]: NOTION_API_VERSION,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const created = await this.notionRequest<NotionPageCreateResponse>(
      `${NOTION_API_BASE_URL}/pages`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          parent: { page_id: parentPageId },
          properties: {
            title: {
              title: splitRichText(pageTitle),
            },
          },
          children: chunks[0] ?? [],
        }),
      },
    );

    const pageId = typeof created.id === 'string' ? created.id : '';
    const pageUrl = typeof created.url === 'string' ? created.url : '';
    if (!pageId || !pageUrl) {
      throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_NOTION_UPSTREAM_ERROR);
    }

    for (let index = 1; index < chunks.length; index += 1) {
      await this.notionRequest(`${NOTION_API_BASE_URL}/blocks/${pageId}/children`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ children: chunks[index] }),
      });
    }

    return { pageUrl };
  }

  private async fetchMaterialContent(
    materialId: string,
    user: AuthenticatedUser,
  ): Promise<Record<string, unknown>> {
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: { pathParams: { materialId } },
      });
      return execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        if (error.httpStatus === 404 || error.httpStatus === 403 || error.httpStatus === 502) {
          throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_MATERIAL_NOT_FOUND);
        }
      }
      throw error;
    }
  }

  private async generateMarkdown(userPrompt: string): Promise<string> {
    try {
      const result = await this.llmProvider.generateResponse({
        systemPrompt: STUDY_GUIDE_SYSTEM_PROMPT,
        messages: [{ role: LlmRole.USER, content: userPrompt }],
        disableToolCalling: true,
        // The chat default (1024) cuts the guide before the quiz.
        maxOutputTokens: MAX_GEMINI_MAX_OUTPUT_TOKENS,
        temperature: STUDY_GUIDE_TEMPERATURE,
      });
      return result.text;
    } catch (error) {
      if (error instanceof LlmProviderError) {
        throw error;
      }
      throw error;
    }
  }

  private parseNotionParentPageId(rawUrl: unknown): string {
    try {
      const parsed = parseSyncnotesLinkUrl(rawUrl);
      if (parsed.provider !== SyncnotesLinkProvider.NOTION) {
        throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_NOTION_INVALID_PARENT_URL);
      }
      return parsed.id;
    } catch (error) {
      if (error instanceof SyncnotesLinkError) {
        throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_NOTION_INVALID_PARENT_URL);
      }
      throw error;
    }
  }

  private async loadOwnedMarkdownDocument(documentId: string, ownerId: string) {
    let doc: Awaited<ReturnType<DocumentsUseCase['getDocumentContent']>>;
    try {
      doc = await this.documentsUseCase.getDocumentContent(documentId, ownerId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_DOCUMENT_NOT_FOUND);
      }
      throw error;
    }
    if (doc.mediaType !== AllowedDocumentMediaType.MARKDOWN) {
      throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_DOCUMENT_NOT_MARKDOWN);
    }
    return doc;
  }

  private async notionRequest<T = unknown>(url: string, init: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NOTION_PUBLISH_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        ...init,
        redirect: 'manual',
        signal: controller.signal,
      });
      if ([401, 403, 404].includes(response.status)) {
        throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_NOTION_UNAUTHORIZED);
      }
      if (!response.ok) {
        throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_NOTION_UPSTREAM_ERROR);
      }
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof StudyGuideError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_NOTION_UPSTREAM_TIMEOUT);
      }
      throw new StudyGuideError(StudyGuideErrorCode.STUDY_GUIDE_NOTION_UPSTREAM_ERROR);
    } finally {
      clearTimeout(timer);
    }
  }
}
