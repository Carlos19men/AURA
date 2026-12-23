/** Props for {@link LoadingState}. */
export interface LoadingStateProps {
  message: string;
}

/** Accessible loading indicator announced via `role="status"`. */
export function LoadingState({ message }: LoadingStateProps) {
  return (
    <div className="status-box" role="status" aria-live="polite">
      {message}
    </div>
  );
}
