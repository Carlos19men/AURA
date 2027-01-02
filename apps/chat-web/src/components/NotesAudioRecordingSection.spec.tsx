import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RECORDING_COPY } from '../constants/copy';
import { NotesAudioRecordingSection } from './NotesAudioRecordingSection';

describe('NotesAudioRecordingSection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should render markdown and select the document when transcription succeeds', async () => {
    const onRegistered = vi.fn();
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ recordingId: 'rec-1' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 'succeeded',
          documentId: 'doc-123',
          fileName: 'clase.md',
          markdown: '## Resumen ejecutivo\n\nContenido clave.',
          truncated: false,
        }),
      } as Response);

    render(<NotesAudioRecordingSection onRegistered={onRegistered} />);

    const input = screen.getByLabelText(RECORDING_COPY.FILE_LABEL);
    const file = new File([new Uint8Array([0x49, 0x44, 0x33])], 'clase.mp3', {
      type: 'audio/mpeg',
    });
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Transcribir' }));

    await waitFor(() => {
      expect(screen.getByText('Contenido clave.')).toBeTruthy();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: RECORDING_COPY.USE_IN_SYNCNOTES_BUTTON }));
    expect(onRegistered).toHaveBeenCalledWith({
      documentId: 'doc-123',
      fileName: 'clase.md',
    });
  });
});
