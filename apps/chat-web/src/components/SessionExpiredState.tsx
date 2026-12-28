import { APP_COPY, CONVERSATION_COPY } from '../constants/copy';

/** Props for {@link SessionExpiredState}. */
export interface SessionExpiredStateProps {
  message?: string;
  onRetry?: () => void;
}

/** Accessible alert displayed when the AURA session cookie is missing, expired, or revoked. */
export function SessionExpiredState({
  message = CONVERSATION_COPY.SESSION_EXPIRED,
  onRetry,
}: SessionExpiredStateProps) {
  return (
    <div className="error-box" role="alert">
      <p className="error-box-text">{message}</p>
      {onRetry ? (
        <button type="button" className="button button-secondary" onClick={onRetry}>
          {APP_COPY.RETRY_BUTTON}
        </button>
      ) : null}
    </div>
  );
}
