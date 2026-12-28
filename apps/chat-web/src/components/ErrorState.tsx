import { APP_COPY } from '../constants/copy';

/** Props for {@link ErrorState}. */
export interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

/** Accessible error alert with an optional retry action. */
export function ErrorState({
  message,
  onRetry,
  retryLabel = APP_COPY.RETRY_BUTTON,
}: ErrorStateProps) {
  return (
    <div className="error-box" role="alert">
      <p className="error-box-text">{message}</p>
      {onRetry ? (
        <button type="button" className="button button-secondary" onClick={onRetry}>
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}
