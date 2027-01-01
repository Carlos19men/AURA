import { describe, expect, it } from 'vitest';
import {
  validateSyncnotesConsultNotesInput,
  validateSyncnotesImportMaterialInput,
} from './g1-validators.js';

const testUser = {
  userId: '00000000-0000-4000-8000-000000000001',
  role: 'USER' as const,
  email: 'student@est.ucab.edu.ve',
  displayName: 'Test Student',
};

describe('SyncNotes classification validators', () => {
  it('should pass classification fields through import input when valid', () => {
    const result = validateSyncnotesImportMaterialInput(
      {
        body: {
          documentId: 'doc-123',
          subjectId: 'INF-101',
          periodId: '2026-1',
          purpose: 'study',
          fileName: 'notes.pdf',
          fileSize: 2048,
          mediaType: 'application/pdf',
          nrc: 'NRC-101',
          teacherName: 'Professor X',
          termCut: 1,
          topic: 'Cloud',
        },
      },
      testUser,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.body?.nrc).toBe('NRC-101');
      expect(result.value.body?.teacherName).toBe('Professor X');
      expect(result.value.body?.termCut).toBe(1);
      expect(result.value.body?.topic).toBe('Cloud');
    }
  });

  it('should pass classification and date filters through consultation input when valid', () => {
    const result = validateSyncnotesConsultNotesInput({
      body: {
        question: 'What did professor X cover?',
        nrc: 'NRC-101',
        teacherName: 'Professor X',
        termCut: 2,
        topic: 'Serverless',
        createdFrom: '2026-09-01',
        createdTo: '2026-09-30',
      },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.body?.teacherName).toBe('Professor X');
      expect(result.value.body?.termCut).toBe(2);
      expect(result.value.body?.createdFrom).toBe('2026-09-01');
      expect(result.value.body?.createdTo).toBe('2026-09-30');
    }
  });
});
