import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ChatApiError,
  ChatApiErrorKind,
  connectCanvas,
  disconnectCanvas,
  getCanvasStatus,
  syncCanvas,
} from '../api/chat-api-client';
import { CanvasConnectionStatus } from '../api/chat-api.types';
import type { CanvasStatusData } from '../api/chat-api.types';
import { CANVAS_COPY } from '../constants/copy';
import { formatCaracasDateTime } from '../utils/agenda-week';
import { Bone, Skeleton } from './Skeleton';

interface CanvasConnectionCardProps {
  onSessionExpired: () => void;
  onSynced: () => void;
}

const HTTP_STATUS_UNAUTHORIZED = 401;
const HTTP_STATUS_SERVICE_UNAVAILABLE = 503;
/** A 401 with this code comes from Canvas through Grupo 1, not from the AURA session. */
const G1_UPSTREAM_ERROR_CODE = 'G1_UPSTREAM_ERROR';

function isRejectedToken(error: unknown): boolean {
  return error instanceof ChatApiError && error.code === G1_UPSTREAM_ERROR_CODE;
}

function mapCanvasError(error: unknown, isConnectAction: boolean): string {
  if (error instanceof ChatApiError) {
    if (isConnectAction && error.status === HTTP_STATUS_UNAUTHORIZED) {
      return CANVAS_COPY.ERROR_INVALID_TOKEN;
    }
    if (error.status === HTTP_STATUS_SERVICE_UNAVAILABLE) {
      return CANVAS_COPY.ERROR_UNAVAILABLE;
    }
  }
  return CANVAS_COPY.ERROR_GENERIC;
}

function getBadgeText(status: CanvasConnectionStatus): string {
  if (status === CanvasConnectionStatus.CONNECTED) {
    return CANVAS_COPY.CONNECTED_BADGE;
  }
  if (status === CanvasConnectionStatus.UNAVAILABLE) {
    return CANVAS_COPY.UNAVAILABLE_BADGE;
  }
  return CANVAS_COPY.DISCONNECTED_BADGE;
}

/** Card allowing students to connect, sync, and disconnect their Canvas personal access token. */
export function CanvasConnectionCard({ onSessionExpired, onSynced }: CanvasConnectionCardProps) {
  const [canvasState, setCanvasState] = useState<CanvasStatusData | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [isConfirmingDisconnect, setIsConfirmingDisconnect] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [syncSummary, setSyncSummary] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;
    getCanvasStatus()
      .then((response) => {
        if (!isCancelled) {
          setCanvasState(response.data);
          setIsLoadingStatus(false);
        }
      })
      .catch((error: unknown) => {
        if (isCancelled) {
          return;
        }
        if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
          onSessionExpired();
          return;
        }
        setErrorMessage(CANVAS_COPY.ERROR_LOAD_STATUS);
        setIsLoadingStatus(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [onSessionExpired]);

  const handleConnect = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmedToken = tokenInput.trim();
      if (!trimmedToken) {
        setErrorMessage(CANVAS_COPY.ERROR_EMPTY_TOKEN);
        return;
      }

      // Clear the token field immediately so it never remains in browser state after submission.
      setTokenInput('');
      setErrorMessage(null);
      setSyncSummary(null);
      setIsBusy(true);

      try {
        const response = await connectCanvas(trimmedToken);
        setCanvasState(response.data);
      } catch (error: unknown) {
        setErrorMessage(mapCanvasError(error, true));
      } finally {
        setIsBusy(false);
      }
    },
    [tokenInput],
  );

  const handleSync = useCallback(async () => {
    setErrorMessage(null);
    setSyncSummary(null);
    setIsBusy(true);

    try {
      const response = await syncCanvas();
      const { syncedCourses, upsertedAssignments, syncedAt } = response.data;
      setCanvasState((prev) =>
        prev ? { ...prev, lastSyncedAt: syncedAt, lastSyncError: null } : prev,
      );
      setSyncSummary(
        `${CANVAS_COPY.SYNC_SUCCESS_PREFIX} ${syncedCourses} ${CANVAS_COPY.SYNC_SUCCESS_COURSES}, ` +
          `${upsertedAssignments} ${CANVAS_COPY.SYNC_SUCCESS_ASSIGNMENTS}.`,
      );
      onSynced();
    } catch (error: unknown) {
      if (
        error instanceof ChatApiError &&
        error.kind === ChatApiErrorKind.UNAUTHORIZED &&
        error.code !== G1_UPSTREAM_ERROR_CODE
      ) {
        onSessionExpired();
        return;
      }
      setErrorMessage(mapCanvasError(error, isRejectedToken(error)));
    } finally {
      setIsBusy(false);
    }
  }, [onSessionExpired, onSynced]);

  const handleConfirmDisconnect = useCallback(async () => {
    setErrorMessage(null);
    setSyncSummary(null);
    setIsBusy(true);

    try {
      const response = await disconnectCanvas();
      setCanvasState(response.data);
      setIsConfirmingDisconnect(false);
      onSynced();
    } catch (error: unknown) {
      if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
        onSessionExpired();
        return;
      }
      setErrorMessage(mapCanvasError(error, false));
    } finally {
      setIsBusy(false);
    }
  }, [onSessionExpired, onSynced]);

  const status = canvasState?.status ?? CanvasConnectionStatus.DISCONNECTED;
  const isConnected = status === CanvasConnectionStatus.CONNECTED;
  const isUnavailable = status === CanvasConnectionStatus.UNAVAILABLE;
  const lastSyncLabel = canvasState?.lastSyncedAt
    ? formatCaracasDateTime(canvasState.lastSyncedAt)
    : CANVAS_COPY.NEVER_SYNCED;

  return (
    <section className="section" aria-label={CANVAS_COPY.TITLE}>
      <div className="item-header">
        <div>
          <h2 className="section-title">{CANVAS_COPY.TITLE}</h2>
          <p className="helper-text">{CANVAS_COPY.DESCRIPTION}</p>
        </div>
        {!isLoadingStatus ? (
          <span className={`badge badge-${status}`}>{getBadgeText(status)}</span>
        ) : (
          <span className="badge" aria-hidden="true">
            <Bone width={9} />
          </span>
        )}
      </div>

      {isLoadingStatus ? (
        <Skeleton label={CANVAS_COPY.LOADING}>
          <div className="form">
            <span className="agenda-details">
              <Bone width={34} />
            </span>
            <span className="button bone" />
          </div>
        </Skeleton>
      ) : null}

      {isUnavailable ? (
        <p className="notice" role="status">
          {CANVAS_COPY.UNAVAILABLE_MESSAGE}
        </p>
      ) : null}

      {!isLoadingStatus && !isConnected && !isUnavailable ? (
        <form className="form" onSubmit={handleConnect}>
          <p className="helper-text">
            <strong>{CANVAS_COPY.STEPS_LABEL}</strong> {CANVAS_COPY.STEPS_TEXT}
          </p>
          <p className="helper-text">{CANVAS_COPY.PRIVACY_NOTE}</p>
          <div className="input-row">
            <label className="visually-hidden" htmlFor="canvas-token-input">
              {CANVAS_COPY.TOKEN_LABEL}
            </label>
            <input
              id="canvas-token-input"
              type="password"
              className="input"
              autoComplete="off"
              spellCheck={false}
              placeholder={CANVAS_COPY.TOKEN_PLACEHOLDER}
              value={tokenInput}
              onChange={(event) => setTokenInput(event.target.value)}
              disabled={isBusy}
            />
            <button type="submit" className="button button-primary" disabled={isBusy}>
              {isBusy ? CANVAS_COPY.CONNECT_BUSY : CANVAS_COPY.CONNECT_BUTTON}
            </button>
          </div>
        </form>
      ) : null}

      {!isLoadingStatus && isConnected ? (
        <div className="form">
          <div className="agenda-details">
            {canvasState?.canvasUserName ? (
              <span>
                <strong>{CANVAS_COPY.USER_LABEL}:</strong> {canvasState.canvasUserName}
              </span>
            ) : null}
            <span>
              <strong>{CANVAS_COPY.LAST_SYNC_LABEL}:</strong> {lastSyncLabel}
            </span>
          </div>

          <div className="actions">
            <button
              type="button"
              className="button button-primary"
              onClick={handleSync}
              disabled={isBusy}
            >
              {isBusy ? CANVAS_COPY.SYNC_BUSY : CANVAS_COPY.SYNC_BUTTON}
            </button>
            {!isConfirmingDisconnect ? (
              <button
                type="button"
                className="button button-quiet"
                onClick={() => setIsConfirmingDisconnect(true)}
                disabled={isBusy}
              >
                {CANVAS_COPY.DISCONNECT_BUTTON}
              </button>
            ) : null}
          </div>

          {isConfirmingDisconnect ? (
            <div
              className="confirm-box"
              role="alertdialog"
              aria-label={CANVAS_COPY.DISCONNECT_CONFIRM_TITLE}
            >
              <p className="section-title">{CANVAS_COPY.DISCONNECT_CONFIRM_TITLE}</p>
              <p className="helper-text">{CANVAS_COPY.DISCONNECT_CONFIRM_MESSAGE}</p>
              <div className="actions">
                <button
                  type="button"
                  className="button button-danger"
                  onClick={handleConfirmDisconnect}
                  disabled={isBusy}
                >
                  {isBusy ? CANVAS_COPY.DISCONNECT_BUSY : CANVAS_COPY.DISCONNECT_CONFIRM_BUTTON}
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setIsConfirmingDisconnect(false)}
                  disabled={isBusy}
                >
                  {CANVAS_COPY.DISCONNECT_CANCEL_BUTTON}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {syncSummary ? (
        <p className="notice" role="status">
          {syncSummary}
        </p>
      ) : null}

      {errorMessage ? (
        <p className="error-text" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </section>
  );
}
