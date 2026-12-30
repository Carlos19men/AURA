import { useCallback, useEffect, useState } from 'react';
import { queryAcademicResources } from '../api/chat-api-client';
import type { ResourceItem } from '../api/chat-api.types';
import { APP_COPY, CAMPUS_PANEL_COPY } from '../constants/copy';

const CAMPUS_PANEL_LIMIT = 4;
const ICON_SIZE = 18;
const ICON_STROKE_WIDTH = 1.6;

type LoadState = 'loading' | 'ready' | 'error';

interface CampusPanelProps {
  /** Whether the authenticated workspace session is ready to fetch resources. */
  enabled: boolean;
}

function formatResourceSubtitle(item: ResourceItem): string {
  const parts = [item.campus.trim(), item.location.trim()].filter((part) => part.length > 0);
  return parts.join(' · ');
}

function formatPanelWarning(warning: string): string {
  if (warning === 'UNVERIFIED_SOURCE') {
    return CAMPUS_PANEL_COPY.WARNING_UNVERIFIED_SOURCE;
  }
  if (warning.startsWith('EXPIRED_REFERENCE:')) {
    return CAMPUS_PANEL_COPY.WARNING_EXPIRED_REFERENCE;
  }
  if (warning.startsWith('STALE_REVIEW:')) {
    return CAMPUS_PANEL_COPY.WARNING_STALE_REVIEW;
  }
  return warning;
}

function ResourceIcon() {
  return (
    <svg
      width={ICON_SIZE}
      height={ICON_SIZE}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zm0 13a3 3 0 0 1 3-3h11" />
    </svg>
  );
}

/** Right-hand desktop context panel listing real institutional resources from SyncAcademia. */
export function CampusPanel({ enabled }: CampusPanelProps) {
  const [state, setState] = useState<LoadState>('loading');
  const [items, setItems] = useState<ResourceItem[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    let isCancelled = false;
    setState('loading');

    queryAcademicResources({ limit: CAMPUS_PANEL_LIMIT })
      .then((response) => {
        if (!isCancelled) {
          setItems(response.data.items);
          setWarnings(response.meta.warnings);
          setState('ready');
        }
      })
      .catch(() => {
        if (!isCancelled) {
          setItems([]);
          setWarnings([]);
          setState('error');
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [enabled, reloadToken]);

  const handleRetry = useCallback((): void => {
    setReloadToken((token) => token + 1);
  }, []);

  return (
    <aside className="campus-panel" aria-label={CAMPUS_PANEL_COPY.TITLE}>
      <h3 className="campus-panel-title">{CAMPUS_PANEL_COPY.TITLE}</h3>

      {state === 'loading' && (
        <p className="campus-panel-status" role="status" aria-live="polite">
          {CAMPUS_PANEL_COPY.LOADING}
        </p>
      )}

      {state === 'error' && (
        <div className="campus-panel-error" role="alert">
          <p className="campus-panel-status">{CAMPUS_PANEL_COPY.ERROR}</p>
          <button
            type="button"
            className="button button-secondary campus-panel-retry"
            onClick={handleRetry}
          >
            {APP_COPY.RETRY_BUTTON}
          </button>
        </div>
      )}

      {state === 'ready' && items.length === 0 && (
        <p className="campus-panel-status" role="status" aria-live="polite">
          {CAMPUS_PANEL_COPY.EMPTY}
        </p>
      )}

      {state === 'ready' && warnings.length > 0 && (
        <div className="resources-warnings" role="status" aria-live="polite">
          {warnings.map((warning, index) => (
            <p key={`${warning}-${index}`} className="resources-warning-item">
              {formatPanelWarning(warning)}
            </p>
          ))}
        </div>
      )}

      {state === 'ready' && items.length > 0 && (
        <ul className="campus-panel-list">
          {items.map((item) => {
            const subtitle = formatResourceSubtitle(item);
            return (
              <li key={item.resourceId} className="campus-panel-row">
                <span className="campus-panel-icon" aria-hidden="true">
                  <ResourceIcon />
                </span>
                <div className="campus-panel-row-body">
                  <strong className="campus-panel-row-name">{item.name}</strong>
                  {subtitle.length > 0 && (
                    <span className="campus-panel-row-meta">{subtitle}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
