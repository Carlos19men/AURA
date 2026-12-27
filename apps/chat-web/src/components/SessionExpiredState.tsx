import { buildGoogleLoginUrl } from '../config/app-config';
import { APP_COPY, CONVERSATION_COPY } from '../constants/copy';

/** Props for {@link SessionExpiredState}. */
export interface SessionExpiredStateProps {
  onRetry?: () => void;
}

/** Accessible alert displayed when the AURA session cookie is missing, expired, or revoked. */
export function SessionExpiredState({ onRetry }: SessionExpiredStateProps) {
  return (
    <div className="error-box" role="alert">
      <p className="error-box-text">{CONVERSATION_COPY.SESSION_EXPIRED}</p>
      <div className="actions">
        <a
          className="button button-primary"
          href={buildGoogleLoginUrl()}
          target="_blank"
          rel="noopener noreferrer"
        >
          {CONVERSATION_COPY.SESSION_LOGIN_LINK}
        </a>
        {onRetry ? (
          <button type="button" className="button button-secondary" onClick={onRetry}>
            {APP_COPY.RETRY_BUTTON}
          </button>
        ) : null}
      </div>
    </div>
  );
}
