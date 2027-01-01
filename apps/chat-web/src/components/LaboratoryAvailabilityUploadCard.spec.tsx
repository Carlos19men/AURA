import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LaboratoryAvailabilityUploadCard } from './LaboratoryAvailabilityUploadCard';

describe('LaboratoryAvailabilityUploadCard', () => {
  it('should render heading and disabled submit button when no file is selected', () => {
    render(<LaboratoryAvailabilityUploadCard />);

    expect(
      screen.getByRole('heading', { name: /disponibilidad de laboratorios/i }),
    ).toBeTruthy();
    const button = screen.getByRole('button', {
      name: /subir disponibilidad/i,
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});
