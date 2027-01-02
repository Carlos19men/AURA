import { useId, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { FILE_PICKER_COPY } from '../constants/copy';
import { formatFileSize, isAcceptedFile } from '../utils/file';
import { FileTile } from './FileTile';
import { Icon } from './Icon';

/** Props for {@link FilePicker}. */
export interface FilePickerProps {
  /** Accessible name, also shown as the hint about what can be chosen. */
  label: string;
  accept: string;
  file: File | null;
  onSelect: (file: File | null) => void;
  disabled?: boolean;
  isBusy?: boolean;
}

/** File field that accepts a click, the keyboard, or a dropped file, and shows what was chosen. */
export function FilePicker({
  label,
  accept,
  file,
  onSelect,
  disabled = false,
  isBusy = false,
}: FilePickerProps) {
  const inputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [isWrongType, setIsWrongType] = useState(false);

  const select = (nextFile: File | null): void => {
    setIsWrongType(false);
    onSelect(nextFile);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const nextFile = event.target.files?.[0];
    // Cancelling the system dialog must not discard the file already chosen.
    if (nextFile) {
      select(nextFile);
    }
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>): void => {
    event.preventDefault();
    setIsDragging(false);
    const nextFile = event.dataTransfer.files[0];
    if (!nextFile || disabled) {
      return;
    }
    if (isAcceptedFile(nextFile, accept)) {
      select(nextFile);
    } else {
      setIsWrongType(true);
    }
  };

  return (
    <div className="file-picker">
      <input
        id={inputId}
        className="visually-hidden"
        type="file"
        aria-label={label}
        accept={accept}
        onChange={handleChange}
        disabled={disabled}
      />
      {file ? (
        <div className={isBusy ? 'file-chosen file-chosen-busy' : 'file-chosen'}>
          <FileTile fileName={file.name} />
          <span className="item-text">
            <span className="item-title">{file.name}</span>
            <span className="helper-text">{formatFileSize(file.size)}</span>
          </span>
          {!disabled ? (
            <button
              type="button"
              className="icon-button"
              aria-label={FILE_PICKER_COPY.REMOVE}
              title={FILE_PICKER_COPY.REMOVE}
              onClick={() => select(null)}
            >
              <Icon name="close" />
            </button>
          ) : null}
        </div>
      ) : (
        <label
          className={isDragging ? 'dropzone dropzone-active' : 'dropzone'}
          htmlFor={inputId}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(!disabled);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
        >
          <Icon name="attach" size={24} />
          <span className="item-title">
            {isDragging ? FILE_PICKER_COPY.DROP : FILE_PICKER_COPY.CHOOSE}
          </span>
          <span className="helper-text">{label}</span>
        </label>
      )}
      {isWrongType ? (
        <p className="error-text" role="alert">
          {FILE_PICKER_COPY.WRONG_TYPE}
        </p>
      ) : null}
    </div>
  );
}
