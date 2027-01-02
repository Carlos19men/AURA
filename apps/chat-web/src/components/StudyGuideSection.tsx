import { useCallback, useEffect, useId, useState } from 'react';
import {
  deleteDocument,
  generateStudyGuide,
  getStudyGuideMarkdown,
  listStudyGuides,
  listSyncnotesMaterials,
  publishStudyGuideToNotion,
} from '../api/chat-api-client';
import type {
  GenerateStudyGuideResponse,
  SavedStudyGuide,
  SyncnotesMaterialItem,
} from '../api/chat-api.types';
import { SAVED_GUIDE_COPY, STUDY_GUIDE_COPY } from '../constants/copy';
import type { NotionConnection } from '../hooks/useNotionConnection';
import { formatCaracasDateTime } from '../utils/agenda-week';
import { getErrorMessage } from '../utils/rate-limit';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { ErrorState } from './ErrorState';
import { Icon } from './Icon';
import { LoadingState } from './LoadingState';
import { MessageMarkdown } from './MessageMarkdown';
import { SavedNotionToken } from './SavedNotionToken';
import { SkeletonRows } from './Skeleton';

const MAX_SELECTED_MATERIALS = 8;

function downloadMarkdownFile(fileName: string, markdown: string): void {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function getGuideTitle(fileName: string): string {
  return fileName.replace(/\.md$/i, '');
}

function getOriginLabel(item: SyncnotesMaterialItem): string {
  if (item.ownedByMe !== false) {
    return STUDY_GUIDE_COPY.OWNED_BADGE;
  }
  return item.contributorName
    ? `${STUDY_GUIDE_COPY.CONTRIBUTED_BY} ${item.contributorName}`
    : STUDY_GUIDE_COPY.SHARED_BADGE;
}

/** Lets students select owned and shared notes to generate and publish a Markdown study guide. */
export function StudyGuideSection({
  refreshKey = 0,
  notion,
}: {
  refreshKey?: number;
  notion?: NotionConnection;
}) {
  const headingId = useId();
  const titleInputId = useId();
  const notionUrlId = useId();
  const notionTokenId = useId();

  const [materials, setMaterials] = useState<SyncnotesMaterialItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [guide, setGuide] = useState<Omit<GenerateStudyGuideResponse, 'sources'> | null>(null);

  const [savedGuides, setSavedGuides] = useState<SavedStudyGuide[]>([]);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SavedStudyGuide | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [parentPageUrl, setParentPageUrl] = useState('');
  const [notionToken, setNotionToken] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);

  const loadMaterials = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const response = await listSyncnotesMaterials();
      setMaterials(response.items);
    } catch {
      setLoadError(STUDY_GUIDE_COPY.LOAD_ERROR);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMaterials();
  }, [loadMaterials, refreshKey]);

  const loadSavedGuides = useCallback(async (): Promise<void> => {
    try {
      setSavedGuides(await listStudyGuides());
      setSavedError(null);
    } catch {
      setSavedError(SAVED_GUIDE_COPY.LOAD_ERROR);
    }
  }, []);

  useEffect(() => {
    void loadSavedGuides();
  }, [loadSavedGuides]);

  const showGuide = (next: Omit<GenerateStudyGuideResponse, 'sources'> | null): void => {
    setGuide(next);
    setPublishError(null);
    setPublishedUrl(null);
  };

  const openGuide = async ({ documentId, fileName }: SavedStudyGuide): Promise<void> => {
    setOpeningId(documentId);
    setSavedError(null);
    try {
      const markdown = await getStudyGuideMarkdown(documentId);
      showGuide({ documentId, fileName, markdown, truncated: false });
    } catch {
      setSavedError(SAVED_GUIDE_COPY.OPEN_ERROR);
    } finally {
      setOpeningId(null);
    }
  };

  const closeDeleteDialog = useCallback((): void => {
    setPendingDelete(null);
    setDeleteError(null);
  }, []);

  const confirmDelete = async (): Promise<void> => {
    if (!pendingDelete) {
      return;
    }
    const { documentId } = pendingDelete;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteDocument(documentId);
      setSavedGuides((previous) => previous.filter((item) => item.documentId !== documentId));
      closeDeleteDialog();
    } catch {
      setDeleteError(SAVED_GUIDE_COPY.DELETE_ERROR);
    } finally {
      setIsDeleting(false);
    }
  };

  const toggleMaterial = (materialId: string): void => {
    setGenerateError(null);
    setSelectedIds((prev) => {
      if (prev.includes(materialId)) {
        return prev.filter((id) => id !== materialId);
      }
      if (prev.length >= MAX_SELECTED_MATERIALS) {
        setGenerateError(STUDY_GUIDE_COPY.SELECT_MAX_ERROR);
        return prev;
      }
      return [...prev, materialId];
    });
  };

  const handleGenerate = async (): Promise<void> => {
    if (selectedIds.length === 0) {
      setGenerateError(STUDY_GUIDE_COPY.SELECT_MIN_ERROR);
      return;
    }
    setIsGenerating(true);
    setGenerateError(null);
    try {
      const trimmedTitle = title.trim();
      const result = await generateStudyGuide({
        materialIds: selectedIds,
        ...(trimmedTitle.length > 0 ? { title: trimmedTitle } : {}),
      });
      showGuide(result);
      void loadSavedGuides();
    } catch (error) {
      setGenerateError(getErrorMessage(error, STUDY_GUIDE_COPY.GENERATE_ERROR));
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePublishNotion = async (): Promise<void> => {
    if (!guide) {
      return;
    }
    const trimmedUrl = parentPageUrl.trim();
    const trimmedToken = notionToken.trim();
    if (trimmedUrl.length === 0 || (trimmedToken.length === 0 && !notion?.saved)) {
      setPublishError(STUDY_GUIDE_COPY.NOTION_VALIDATION_ERROR);
      return;
    }
    setIsPublishing(true);
    setPublishError(null);
    setPublishedUrl(null);
    try {
      const result = await publishStudyGuideToNotion({
        documentId: guide.documentId,
        parentPageUrl: trimmedUrl,
        notionToken: trimmedToken,
      });
      void notion?.refresh();
      setPublishedUrl(result.pageUrl);
      setNotionToken('');
    } catch (error) {
      setPublishError(
        (error as { code?: string }).code === 'STUDY_GUIDE_NOTION_UNAUTHORIZED'
          ? STUDY_GUIDE_COPY.NOTION_UNAUTHORIZED_ERROR
          : STUDY_GUIDE_COPY.NOTION_PUBLISH_ERROR,
      );
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <section className="section" aria-labelledby={headingId}>
      <h2 id={headingId} className="visually-hidden">
        {STUDY_GUIDE_COPY.TITLE}
      </h2>

      {guide ? null : (
        <>
          {savedGuides.length > 0 ? (
            <>
              <h3 className="section-title">{SAVED_GUIDE_COPY.LIST_TITLE}</h3>
              <ul className="item-list">
                {savedGuides.map((item) => {
                  const guideTitle = getGuideTitle(item.fileName);
                  return (
                    <li key={item.documentId} className="item item-row">
                      <button
                        type="button"
                        className="item-text item-open"
                        aria-label={`${SAVED_GUIDE_COPY.OPEN_LABEL}: ${guideTitle}`}
                        disabled={openingId !== null}
                        onClick={() => void openGuide(item)}
                      >
                        <span className="item-title">{guideTitle}</span>
                        <span className="helper-text">
                          {openingId === item.documentId
                            ? SAVED_GUIDE_COPY.OPENING
                            : formatCaracasDateTime(item.createdAt)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`${SAVED_GUIDE_COPY.DELETE_BUTTON}: ${guideTitle}`}
                        title={SAVED_GUIDE_COPY.DELETE_BUTTON}
                        onClick={() => setPendingDelete(item)}
                      >
                        <Icon name="trash" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <h3 className="section-title">{SAVED_GUIDE_COPY.NEW_TITLE}</h3>
            </>
          ) : null}
          {savedError ? (
            <p className="error-text" role="alert">
              {savedError}
            </p>
          ) : null}
          <p className="helper-text">{STUDY_GUIDE_COPY.DESCRIPTION}</p>

          {!isLoading && loadError ? (
            <ErrorState
              message={loadError}
              onRetry={() => void loadMaterials()}
              retryLabel={STUDY_GUIDE_COPY.RETRY}
            />
          ) : null}
          {!isLoading && !loadError && materials.length === 0 ? (
            <p className="helper-text">{STUDY_GUIDE_COPY.EMPTY}</p>
          ) : null}

          {isLoading || (!loadError && materials.length > 0) ? (
            <div className="form">
              {isLoading ? (
                <SkeletonRows
                  label={STUDY_GUIDE_COPY.LOADING}
                  leading={<span className="checkbox-bone bone" />}
                />
              ) : (
                <ul className="item-list">
                  {materials.map((item) => (
                    <li key={item.materialId}>
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(item.materialId)}
                          onChange={() => toggleMaterial(item.materialId)}
                        />
                        <span className="item-text">
                          <span className="item-title">{item.title}</span>{' '}
                          <span className="helper-text">{getOriginLabel(item)}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}

              <div className="field">
                <label className="field-label" htmlFor={titleInputId}>
                  {STUDY_GUIDE_COPY.TITLE_LABEL}
                </label>
                <input
                  className="input"
                  id={titleInputId}
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder={STUDY_GUIDE_COPY.TITLE_PLACEHOLDER}
                />
              </div>

              <button
                type="button"
                className="button button-primary"
                disabled={isGenerating || isLoading}
                onClick={() => void handleGenerate()}
              >
                {isGenerating ? STUDY_GUIDE_COPY.GENERATE_BUSY : STUDY_GUIDE_COPY.GENERATE_BUTTON}
              </button>

              {isGenerating ? <LoadingState message={STUDY_GUIDE_COPY.GENERATING} /> : null}
              {generateError ? (
                <p className="error-text" role="alert">
                  {generateError}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {pendingDelete ? (
        <ConfirmDeleteDialog
          itemName={getGuideTitle(pendingDelete.fileName)}
          copy={SAVED_GUIDE_COPY}
          isDeleting={isDeleting}
          error={deleteError}
          onCancel={closeDeleteDialog}
          onConfirm={() => void confirmDelete()}
        />
      ) : null}

      {guide ? (
        <div className="result">
          <button
            type="button"
            className="button button-text button-back"
            onClick={() => showGuide(null)}
          >
            <Icon name="previous" />
            {SAVED_GUIDE_COPY.BACK_BUTTON}
          </button>
          {guide.truncated ? (
            <p className="helper-text">{STUDY_GUIDE_COPY.TRUNCATED_NOTICE}</p>
          ) : null}
          <div className="message-content">
            <MessageMarkdown content={guide.markdown} />
          </div>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => downloadMarkdownFile(guide.fileName, guide.markdown)}
          >
            {STUDY_GUIDE_COPY.DOWNLOAD_BUTTON}
          </button>

          <div className="form">
            <h3 className="section-title">{STUDY_GUIDE_COPY.NOTION_HEADING}</h3>
            <p className="helper-text">{STUDY_GUIDE_COPY.NOTION_EXPLANATION}</p>
            <div className="field">
              <label className="field-label" htmlFor={notionUrlId}>
                {STUDY_GUIDE_COPY.NOTION_URL_LABEL}
              </label>
              <input
                className="input"
                id={notionUrlId}
                type="url"
                value={parentPageUrl}
                onChange={(event) => setParentPageUrl(event.target.value)}
                placeholder={STUDY_GUIDE_COPY.NOTION_URL_PLACEHOLDER}
              />
            </div>
            {notion?.saved ? (
              <SavedNotionToken onForget={() => void notion.forget()} />
            ) : (
              <div className="field">
                <label className="field-label" htmlFor={notionTokenId}>
                  {STUDY_GUIDE_COPY.NOTION_TOKEN_LABEL}
                </label>
                <input
                  className="input"
                  id={notionTokenId}
                  type="password"
                  value={notionToken}
                  onChange={(event) => setNotionToken(event.target.value)}
                  placeholder={STUDY_GUIDE_COPY.NOTION_TOKEN_PLACEHOLDER}
                />
              </div>
            )}
            <button
              type="button"
              className="button button-secondary"
              disabled={isPublishing}
              onClick={() => void handlePublishNotion()}
            >
              {isPublishing
                ? STUDY_GUIDE_COPY.NOTION_PUBLISH_BUSY
                : STUDY_GUIDE_COPY.NOTION_PUBLISH_BUTTON}
            </button>
            {publishError ? (
              <p className="error-text" role="alert">
                {publishError}
              </p>
            ) : null}
            {publishedUrl ? (
              <p className="helper-text">
                {STUDY_GUIDE_COPY.NOTION_SUCCESS_PREFIX}{' '}
                <a href={publishedUrl} target="_blank" rel="noreferrer">
                  {STUDY_GUIDE_COPY.NOTION_OPEN_LINK}
                </a>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
