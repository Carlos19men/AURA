import { describe, expect, it } from 'vitest';
import {
  AllowedRecordingExtension,
  RecordingErrorCode,
  SyncnotesRecordingError,
} from './syncnotes-recording.constants.js';
import {
  buildRecordingNotesFileName,
  combineNotesWithTranscript,
  hasValidAudioMagicBytes,
  validateRecordingExtension,
  parseRecordingVocabulary,
} from './syncnotes-recording.validator.js';

describe('syncnotes-recording.validator', () => {
  it('should reject a non-audio file disguised as mp3 when magic bytes do not match', () => {
    const fakeMp3Header = Buffer.from('%PDF-1.7 fake content', 'utf8');

    const result = hasValidAudioMagicBytes(fakeMp3Header, AllowedRecordingExtension.MP3);

    expect(result).toBe(false);
  });

  it('should accept ogg voice notes only when the Ogg signature matches', () => {
    const header = Buffer.from('OggS\x00\x02', 'binary');

    expect(hasValidAudioMagicBytes(header, AllowedRecordingExtension.OGG)).toBe(true);
    expect(hasValidAudioMagicBytes(header, AllowedRecordingExtension.OPUS)).toBe(true);
    expect(hasValidAudioMagicBytes(Buffer.from('ID3'), AllowedRecordingExtension.OGG)).toBe(false);
  });

  it('should accept valid mp3, m4a, and wav headers when magic bytes match', () => {
    const mp3Header = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00]);
    const m4aHeader = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);
    const wavHeader = Buffer.from('RIFF\x24\x00\x00\x00WAVE', 'binary');

    expect(hasValidAudioMagicBytes(mp3Header, AllowedRecordingExtension.MP3)).toBe(true);
    expect(hasValidAudioMagicBytes(m4aHeader, AllowedRecordingExtension.M4A)).toBe(true);
    expect(hasValidAudioMagicBytes(wavHeader, AllowedRecordingExtension.WAV)).toBe(true);
  });

  it('should throw unsupported format error when extension is not allowed', () => {
    expect(() => validateRecordingExtension('lecture.aac')).toThrow(SyncnotesRecordingError);
    try {
      validateRecordingExtension('lecture.aac');
    } catch (error) {
      expect(error).toBeInstanceOf(SyncnotesRecordingError);
      expect((error as SyncnotesRecordingError).code).toBe(
        RecordingErrorCode.RECORDING_UNSUPPORTED_FORMAT,
      );
    }
  });

  it('should build a markdown filename and append the transcript section', () => {
    expect(buildRecordingNotesFileName('Clase 1 Redes.mp3')).toBe('Clase-1-Redes.md');
    expect(combineNotesWithTranscript('## Resumen ejecutivo\nOk', 'Hola clase')).toBe(
      '## Resumen ejecutivo\nOk\n\n## Transcripción\n\nHola clase\n',
    );
  });
});

describe('parseRecordingVocabulary', () => {
  it('splits, deduplicates and bounds the terms', () => {
    const long = 'x'.repeat(61);
    expect(parseRecordingVocabulary(` AVL, Dijkstra;AVL\n${long}, `)).toEqual(['AVL', 'Dijkstra']);
    const many = Array.from({ length: 150 }, (_, i) => `t${i}`).join(',');
    expect(parseRecordingVocabulary(many)).toHaveLength(100);
    expect(parseRecordingVocabulary(undefined)).toEqual([]);
    expect(parseRecordingVocabulary(['a'])).toEqual([]);
  });
});
