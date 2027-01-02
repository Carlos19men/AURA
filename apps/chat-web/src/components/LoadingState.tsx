/** Props for {@link LoadingState}. */
export interface LoadingStateProps {
  message: string;
}

/** Announces a process the student is waiting for, such as an upload or a search. */
export function LoadingState({ message }: LoadingStateProps) {
  return (
    <div className="activity" role="status" aria-live="polite">
      <span className="activity-mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="activity-text">{message}</span>
    </div>
  );
}
