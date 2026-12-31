import { useEffect, useId, useRef } from 'react';
import { MATERIALS_LIST_COPY } from '../constants/copy';
import { ErrorState } from './ErrorState';

/** Props for {@link ConfirmDeleteDialog}. */
export interface ConfirmDeleteDialogProps {
  fileName: string;
  isDeleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Keyboard-accessible modal dialog confirming permanent deletion of a private file.
 * Clearly states that notes already imported into SyncNotes are not deleted.
 */
export function ConfirmDeleteDialog({
  fileName,
  isDeleting,
  error,
  onCancel,
  onConfirm,
}: ConfirmDeleteDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    // Native modal dialog: backdrop and focus trap for free (jsdom lacks showModal).
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !isDeleting) {
        event.preventDefault();
        onCancel();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus();
    };
  }, [isDeleting, onCancel]);

  return (
    <dialog
      ref={dialogRef}
      className="dialog-surface"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => event.preventDefault()}
    >
      <h3 id={titleId} className="dialog-title">
        {MATERIALS_LIST_COPY.DELETE_DIALOG_TITLE}
      </h3>
      <div id={descriptionId} className="dialog-body">
        <p className="helper-text">
          {MATERIALS_LIST_COPY.DELETE_DIALOG_FILE_PREFIX} <strong>{fileName}</strong>?
        </p>
        <p className="helper-text">{MATERIALS_LIST_COPY.DELETE_DIALOG_DESCRIPTION}</p>
        <p className="helper-text">{MATERIALS_LIST_COPY.DELETE_DIALOG_NOTES_IMPACT}</p>
      </div>

      {error ? <ErrorState message={error} /> : null}

      <div className="actions">
        <button
          ref={cancelButtonRef}
          type="button"
          className="button button-secondary"
          onClick={onCancel}
          disabled={isDeleting}
        >
          {MATERIALS_LIST_COPY.DELETE_DIALOG_CANCEL}
        </button>
        <button
          type="button"
          className="button button-danger"
          onClick={onConfirm}
          disabled={isDeleting}
        >
          {isDeleting
            ? MATERIALS_LIST_COPY.DELETE_DIALOG_BUSY
            : MATERIALS_LIST_COPY.DELETE_DIALOG_CONFIRM}
        </button>
      </div>
    </dialog>
  );
}
