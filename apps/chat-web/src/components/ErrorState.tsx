import { APP_COPY } from '../constants/copy';

/** Props for {@link ErrorState}. */
export interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
}

/** Accessible error alert with an optional retry action. */
export function ErrorState({ message, onRetry }: ErrorStateProps) {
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
