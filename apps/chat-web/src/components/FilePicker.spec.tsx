import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FILE_PICKER_COPY } from '../constants/copy';
import { FilePicker } from './FilePicker';

const PDF = new File(['%PDF-1.7'], 'Apunte.PDF', { type: '' });

afterEach(cleanup);

function renderPicker(file: File | null = null) {
  const onSelect = vi.fn();
  render(
    <FilePicker label="Solo PDF" accept=".pdf,application/pdf" file={file} onSelect={onSelect} />,
  );
  return onSelect;
}

function drop(file: File): void {
  const zone = screen.getByText(FILE_PICKER_COPY.CHOOSE).closest('label')!;
  fireEvent.drop(zone, { dataTransfer: { files: [file] } });
}

describe('FilePicker', () => {
  it('should select a dropped file when its type is accepted', () => {
    const onSelect = renderPicker();
    drop(PDF);
    expect(onSelect).toHaveBeenCalledWith(PDF);
  });

  it('should explain the problem when a dropped file has another type', () => {
    const onSelect = renderPicker();
    drop(new File(['x'], 'foto.png', { type: 'image/png' }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(FILE_PICKER_COPY.WRONG_TYPE);
  });

  it('should keep the chosen file when the system dialog is cancelled and clear it on request', () => {
    const onSelect = renderPicker(PDF);
    fireEvent.change(screen.getByLabelText('Solo PDF'), { target: { files: [] } });
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: FILE_PICKER_COPY.REMOVE }));
    expect(onSelect).toHaveBeenCalledWith(null);
  });
});
