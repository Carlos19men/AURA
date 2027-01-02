import { useCallback, useEffect, useId, useState } from 'react';
import {
  generateStudyGuide,
  listSyncnotesMaterials,
  publishStudyGuideToNotion,
} from '../api/chat-api-client';
import type { GenerateStudyGuideResponse, SyncnotesMaterialItem } from '../api/chat-api.types';
import { STUDY_GUIDE_COPY } from '../constants/copy';
import type { NotionConnection } from '../hooks/useNotionConnection';
import { LoadingState } from './LoadingState';
import { SavedNotionToken } from './SavedNotionToken';
import { MessageMarkdown } from './MessageMarkdown';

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
  const [guide, setGuide] = useState<GenerateStudyGuideResponse | null>(null);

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
    setPublishError(null);
    setPublishedUrl(null);
    try {
      const trimmedTitle = title.trim();
      const result = await generateStudyGuide({
        materialIds: selectedIds,
        ...(trimmedTitle.length > 0 ? { title: trimmedTitle } : {}),
      });
      setGuide(result);
    } catch {
      setGenerateError(STUDY_GUIDE_COPY.GENERATE_ERROR);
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
    <section className="notes-import-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="notes-import-heading">
        {STUDY_GUIDE_COPY.TITLE}
      </h2>
      <p className="helper-text">{STUDY_GUIDE_COPY.DESCRIPTION}</p>

      {isLoading ? <LoadingState message={STUDY_GUIDE_COPY.LOADING} /> : null}
      {!isLoading && loadError ? (
        <div className="error-box">
          <p className="helper-text">{loadError}</p>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => void loadMaterials()}
          >
            {STUDY_GUIDE_COPY.RETRY}
          </button>
        </div>
      ) : null}
      {!isLoading && !loadError && materials.length === 0 ? (
        <p className="helper-text">{STUDY_GUIDE_COPY.EMPTY}</p>
      ) : null}

      {!isLoading && !loadError && materials.length > 0 ? (
        <div className="document-upload-form">
          <ul className="import-list">
            {materials.map((item) => (
              <li key={item.materialId} className="import-item">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(item.materialId)}
                    onChange={() => toggleMaterial(item.materialId)}
                  />
                  <span className="import-document-name">{item.title}</span>{' '}
                  <span className="helper-text">
                    {item.ownedByMe === false
                      ? STUDY_GUIDE_COPY.SHARED_BADGE
                      : STUDY_GUIDE_COPY.OWNED_BADGE}
                  </span>
                </label>
                {item.contributorName ? (
                  <p className="helper-text">
                    {STUDY_GUIDE_COPY.CONTRIBUTED_BY} {item.contributorName}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>

          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={titleInputId}>
              {STUDY_GUIDE_COPY.TITLE_LABEL}
            </label>
            <input
              className="document-upload-select"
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
            disabled={isGenerating}
            onClick={() => void handleGenerate()}
          >
            {isGenerating ? STUDY_GUIDE_COPY.GENERATE_BUSY : STUDY_GUIDE_COPY.GENERATE_BUTTON}
          </button>

          {generateError ? <p className="error-text">{generateError}</p> : null}
        </div>
      ) : null}

      {guide ? (
        <div className="study-guide-result">
          {guide.truncated ? (
            <p className="helper-text">{STUDY_GUIDE_COPY.TRUNCATED_NOTICE}</p>
          ) : null}
          <div className="study-guide-markdown">
            <MessageMarkdown content={guide.markdown} />
          </div>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => downloadMarkdownFile(guide.fileName, guide.markdown)}
          >
            {STUDY_GUIDE_COPY.DOWNLOAD_BUTTON}
          </button>

          <div className="document-upload-form">
            <h3>{STUDY_GUIDE_COPY.NOTION_HEADING}</h3>
            <p className="helper-text">{STUDY_GUIDE_COPY.NOTION_EXPLANATION}</p>
            <div className="document-upload-field">
              <label className="message-form-label" htmlFor={notionUrlId}>
                {STUDY_GUIDE_COPY.NOTION_URL_LABEL}
              </label>
              <input
                className="document-upload-select"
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
              <div className="document-upload-field">
                <label className="message-form-label" htmlFor={notionTokenId}>
                  {STUDY_GUIDE_COPY.NOTION_TOKEN_LABEL}
                </label>
                <input
                  className="document-upload-select"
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
            {publishError ? <p className="error-text">{publishError}</p> : null}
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
