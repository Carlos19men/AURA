import { useEffect, useId, useRef } from 'react';
import { DIALOG_COPY } from '../constants/copy';
import { ErrorState } from './ErrorState';

/** Texts of {@link ConfirmDeleteDialog}; an empty impact line is left out. */
export type DeleteDialogCopy = Record<
  | 'DELETE_DIALOG_TITLE'
  | 'DELETE_DIALOG_PREFIX'
  | 'DELETE_DIALOG_DESCRIPTION'
  | 'DELETE_DIALOG_IMPACT'
  | 'DELETE_DIALOG_CONFIRM'
  | 'DELETE_DIALOG_BUSY',
  string
>;

/** Props for {@link ConfirmDeleteDialog}. */
export interface ConfirmDeleteDialogProps {
  itemName: string;
  copy: DeleteDialogCopy;
  isDeleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Keyboard-accessible modal dialog that explains a deletion and asks to confirm it. */
export function ConfirmDeleteDialog({
  itemName,
  copy,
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
        {copy.DELETE_DIALOG_TITLE}
      </h3>
      <div id={descriptionId} className="dialog-body">
        <p className="helper-text">
          {copy.DELETE_DIALOG_PREFIX} <strong>{itemName}</strong>?
        </p>
        <p className="helper-text">{copy.DELETE_DIALOG_DESCRIPTION}</p>
        {copy.DELETE_DIALOG_IMPACT ? (
          <p className="helper-text">{copy.DELETE_DIALOG_IMPACT}</p>
        ) : null}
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
          {DIALOG_COPY.CANCEL}
        </button>
        <button
          type="button"
          className="button button-danger"
          onClick={onConfirm}
          disabled={isDeleting}
        >
          {isDeleting ? copy.DELETE_DIALOG_BUSY : copy.DELETE_DIALOG_CONFIRM}
        </button>
      </div>
    </dialog>
  );
}
