import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LAB_UPLOAD_COPY } from '../constants/copy';
import { LaboratoryAvailabilityUploadCard } from './LaboratoryAvailabilityUploadCard';

describe('LaboratoryAvailabilityUploadCard', () => {
  it('should offer the submit button only when a file is selected', () => {
    render(<LaboratoryAvailabilityUploadCard />);

    expect(screen.getByRole('heading', { name: /disponibilidad de laboratorios/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /subir disponibilidad/i })).toBeNull();
    fireEvent.change(screen.getByLabelText(LAB_UPLOAD_COPY.FILE_LABEL), {
      target: { files: [new File(['PK'], 'laboratorios.xlsx')] },
    });
    expect(screen.getByText('laboratorios.xlsx')).toBeTruthy();
    expect(screen.getByRole('button', { name: /subir disponibilidad/i })).toBeTruthy();
  });
});
