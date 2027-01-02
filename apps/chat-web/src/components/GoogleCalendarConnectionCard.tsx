import { useCallback, useEffect, useState } from 'react';
import {
  ChatApiError,
  ChatApiErrorKind,
  disconnectGoogleCalendar,
  GOOGLE_CALENDAR_CONNECT_URL,
  getGoogleCalendarStatus,
  syncGoogleCalendar,
} from '../api/chat-api-client';
import { GoogleCalendarConnectionStatus } from '../api/chat-api.types';
import type { GoogleCalendarStatusData } from '../api/chat-api.types';
import { GOOGLE_CALENDAR_COPY } from '../constants/copy';
import { formatCaracasDateTime } from '../utils/agenda-week';
import { Bone, Skeleton } from './Skeleton';

interface GoogleCalendarConnectionCardProps {
  onSessionExpired: () => void;
}

const HTTP_STATUS_SERVICE_UNAVAILABLE = 503;
const OAUTH_RESULT_PARAM = 'googleCalendar';
const OAUTH_RESULT_CONNECTED = 'connected';
const OAUTH_RESULT_ERROR = 'error';
const OAUTH_RESULT_UNAVAILABLE = 'unavailable';

type ReturnBanner = { kind: 'success' | 'error'; message: string } | null;

function readInitialReturnBanner(): ReturnBanner {
  if (typeof window === 'undefined') {
    return null;
  }
  const value = new URLSearchParams(window.location.search).get(OAUTH_RESULT_PARAM);
  if (value === OAUTH_RESULT_CONNECTED) {
    return { kind: 'success', message: GOOGLE_CALENDAR_COPY.RETURN_SUCCESS_MESSAGE };
  }
  if (value === OAUTH_RESULT_UNAVAILABLE) {
    return { kind: 'error', message: GOOGLE_CALENDAR_COPY.RETURN_UNAVAILABLE_MESSAGE };
  }
  if (value === OAUTH_RESULT_ERROR) {
    return { kind: 'error', message: GOOGLE_CALENDAR_COPY.RETURN_ERROR_MESSAGE };
  }
  return null;
}

function mapCalendarError(error: unknown): string {
  if (error instanceof ChatApiError && error.status === HTTP_STATUS_SERVICE_UNAVAILABLE) {
    return GOOGLE_CALENDAR_COPY.ERROR_UNAVAILABLE;
  }
  return GOOGLE_CALENDAR_COPY.ERROR_GENERIC;
}

function getBadgeText(status: GoogleCalendarConnectionStatus): string {
  if (status === GoogleCalendarConnectionStatus.CONNECTED) {
    return GOOGLE_CALENDAR_COPY.CONNECTED_BADGE;
  }
  if (status === GoogleCalendarConnectionStatus.RECONNECT_REQUIRED) {
    return GOOGLE_CALENDAR_COPY.RECONNECT_BADGE;
  }
  if (status === GoogleCalendarConnectionStatus.UNAVAILABLE) {
    return GOOGLE_CALENDAR_COPY.UNAVAILABLE_BADGE;
  }
  return GOOGLE_CALENDAR_COPY.DISCONNECTED_BADGE;
}

/** Card allowing students to connect, sync, reconnect, and disconnect Google Calendar. */
export function GoogleCalendarConnectionCard({
  onSessionExpired,
}: GoogleCalendarConnectionCardProps) {
  const [calendarState, setCalendarState] = useState<GoogleCalendarStatusData | null>(null);
  const [returnBanner] = useState<ReturnBanner>(() => readInitialReturnBanner());
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [isConfirmingDisconnect, setIsConfirmingDisconnect] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [syncSummary, setSyncSummary] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;
    getGoogleCalendarStatus()
      .then((response) => {
        if (!isCancelled) {
          setCalendarState(response.data);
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
        setErrorMessage(GOOGLE_CALENDAR_COPY.ERROR_LOAD_STATUS);
        setIsLoadingStatus(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [onSessionExpired]);

  const handleSync = useCallback(async () => {
    setErrorMessage(null);
    setSyncSummary(null);
    setIsBusy(true);

    try {
      const response = await syncGoogleCalendar();
      const { calendarId, upsertedEvents, deletedEvents, syncedAt, status } = response.data;
      setCalendarState((prev) =>
        prev
          ? {
              ...prev,
              status,
              calendarId,
              needsReconnection: false,
              lastSyncedAt: syncedAt,
              lastSyncError: null,
            }
          : prev,
      );
      setSyncSummary(
        `${GOOGLE_CALENDAR_COPY.SYNC_SUCCESS_PREFIX} ` +
          `${upsertedEvents} ${GOOGLE_CALENDAR_COPY.SYNC_SUCCESS_UPSERTED}, ` +
          `${deletedEvents} ${GOOGLE_CALENDAR_COPY.SYNC_SUCCESS_DELETED}.`,
      );
    } catch (error: unknown) {
      if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
        onSessionExpired();
        return;
      }
      setErrorMessage(mapCalendarError(error));
    } finally {
      setIsBusy(false);
    }
  }, [onSessionExpired]);

  const handleConfirmDisconnect = useCallback(async () => {
    setErrorMessage(null);
    setSyncSummary(null);
    setIsBusy(true);

    try {
      const response = await disconnectGoogleCalendar();
      setCalendarState(response.data);
      setIsConfirmingDisconnect(false);
    } catch (error: unknown) {
      if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
        onSessionExpired();
        return;
      }
      setErrorMessage(mapCalendarError(error));
    } finally {
      setIsBusy(false);
    }
  }, [onSessionExpired]);

  const status = calendarState?.status ?? GoogleCalendarConnectionStatus.DISCONNECTED;
  const isConnected = status === GoogleCalendarConnectionStatus.CONNECTED;
  const isReconnectRequired = status === GoogleCalendarConnectionStatus.RECONNECT_REQUIRED;
  const isUnavailable = status === GoogleCalendarConnectionStatus.UNAVAILABLE;
  const lastSyncLabel = calendarState?.lastSyncedAt
    ? formatCaracasDateTime(calendarState.lastSyncedAt)
    : GOOGLE_CALENDAR_COPY.NEVER_SYNCED;

  return (
    <section className="section" aria-label={GOOGLE_CALENDAR_COPY.TITLE}>
      <div className="item-header">
        <div>
          <h2 className="section-title">{GOOGLE_CALENDAR_COPY.TITLE}</h2>
          <p className="helper-text">{GOOGLE_CALENDAR_COPY.DESCRIPTION}</p>
        </div>
        {!isLoadingStatus ? (
          <span className={`badge badge-${status}`}>{getBadgeText(status)}</span>
        ) : (
          <span className="badge" aria-hidden="true">
            <Bone width={9} />
          </span>
        )}
      </div>

      {returnBanner?.kind === 'success' ? (
        <p className="notice" role="status">
          {returnBanner.message}
        </p>
      ) : null}

      {returnBanner?.kind === 'error' ? (
        <p className="error-text" role="alert">
          {returnBanner.message}
        </p>
      ) : null}

      {isLoadingStatus ? (
        <Skeleton label={GOOGLE_CALENDAR_COPY.LOADING}>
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
          {GOOGLE_CALENDAR_COPY.UNAVAILABLE_MESSAGE}
        </p>
      ) : null}

      {!isLoadingStatus && !isConnected && !isReconnectRequired && !isUnavailable ? (
        <div className="form">
          <p className="helper-text">{GOOGLE_CALENDAR_COPY.PRIVACY_NOTE}</p>
          <div className="actions">
            <a className="button button-primary" href={GOOGLE_CALENDAR_CONNECT_URL}>
              {GOOGLE_CALENDAR_COPY.CONNECT_BUTTON}
            </a>
          </div>
        </div>
      ) : null}

      {!isLoadingStatus && (isConnected || isReconnectRequired) ? (
        <div className="form">
          {isReconnectRequired ? (
            <p className="notice" role="status">
              {GOOGLE_CALENDAR_COPY.RECONNECT_NOTICE}
            </p>
          ) : null}

          <div className="agenda-details">
            <span>
              <strong>{GOOGLE_CALENDAR_COPY.LAST_SYNC_LABEL}:</strong> {lastSyncLabel}
            </span>
          </div>

          <div className="actions">
            {isReconnectRequired ? (
              <a className="button button-primary" href={GOOGLE_CALENDAR_CONNECT_URL}>
                {GOOGLE_CALENDAR_COPY.RECONNECT_BUTTON}
              </a>
            ) : (
              <button
                type="button"
                className="button button-primary"
                onClick={handleSync}
                disabled={isBusy}
              >
                {isBusy ? GOOGLE_CALENDAR_COPY.SYNC_BUSY : GOOGLE_CALENDAR_COPY.SYNC_BUTTON}
              </button>
            )}
            {!isConfirmingDisconnect ? (
              <button
                type="button"
                className="button button-quiet"
                onClick={() => setIsConfirmingDisconnect(true)}
                disabled={isBusy}
              >
                {GOOGLE_CALENDAR_COPY.DISCONNECT_BUTTON}
              </button>
            ) : null}
          </div>

          {isConfirmingDisconnect ? (
            <div
              className="confirm-box"
              role="alertdialog"
              aria-label={GOOGLE_CALENDAR_COPY.DISCONNECT_CONFIRM_TITLE}
            >
              <p className="section-title">{GOOGLE_CALENDAR_COPY.DISCONNECT_CONFIRM_TITLE}</p>
              <p className="helper-text">{GOOGLE_CALENDAR_COPY.DISCONNECT_CONFIRM_MESSAGE}</p>
              <div className="actions">
                <button
                  type="button"
                  className="button button-danger"
                  onClick={handleConfirmDisconnect}
                  disabled={isBusy}
                >
                  {isBusy
                    ? GOOGLE_CALENDAR_COPY.DISCONNECT_BUSY
                    : GOOGLE_CALENDAR_COPY.DISCONNECT_CONFIRM_BUTTON}
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setIsConfirmingDisconnect(false)}
                  disabled={isBusy}
                >
                  {GOOGLE_CALENDAR_COPY.DISCONNECT_CANCEL_BUTTON}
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
