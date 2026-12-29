import { describe, expect, it } from 'vitest';
import { IMPORT_SERVICE_SYNCNOTES, NotesImportStatus } from '../conversations.constants.js';
import {
  extractImportAcceptedOutput,
  extractOperationStatusOutput,
  normalizeNotesImportStatus,
  resolveSyncnotesImportPurpose,
  sanitizeImportStatusUrl,
  toPublicImportReference,
} from './notes-import.mapper.js';

describe('notes-import.mapper', () => {
  it('should resolve SyncNotes import purpose from body, falling back to valid document purpose or study', () => {
    expect(resolveSyncnotesImportPurpose('course_material', 'study')).toBe('course_material');
    expect(resolveSyncnotesImportPurpose(undefined, 'academic_notes')).toBe('academic_notes');
    expect(resolveSyncnotesImportPurpose(undefined, 'private_study')).toBe('private_study');
    expect(resolveSyncnotesImportPurpose(undefined, 'academic_schedule_import')).toBe('study');
    expect(resolveSyncnotesImportPurpose('invalid_purpose', 'academic_schedule_import')).toBe(
      'study',
    );
  });

  it('should normalize valid operation statuses and reject unknown statuses', () => {
    expect(normalizeNotesImportStatus('queued')).toBe(NotesImportStatus.QUEUED);
    expect(normalizeNotesImportStatus('  PROCESSING ')).toBe(NotesImportStatus.PROCESSING);
    expect(normalizeNotesImportStatus('Succeeded')).toBe(NotesImportStatus.SUCCEEDED);
    expect(normalizeNotesImportStatus('FAILED')).toBe(NotesImportStatus.FAILED);
    expect(normalizeNotesImportStatus('unknown')).toBeNull();
    expect(normalizeNotesImportStatus(123)).toBeNull();
  });

  it('should sanitize statusUrl and reject unsafe schemes, credentials, or markup', () => {
    expect(sanitizeImportStatusUrl('/api/v1/syncnotes/operations/op-1')).toBe(
      '/api/v1/syncnotes/operations/op-1',
    );
    expect(sanitizeImportStatusUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeImportStatusUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeImportStatusUrl('https://user:pass@evil.example/op')).toBeNull();
    expect(sanitizeImportStatusUrl('/api/v1/<script>')).toBeNull();
  });

  it('should parse valid 202 accepted import payload and reject invalid payloads', () => {
    const parsed = extractImportAcceptedOutput({
      operationId: 'op-100',
      status: 'queued',
      statusUrl: '/api/v1/syncnotes/operations/op-100',
      materialId: '33333333-3333-4333-8333-333333333331',
      expiresAt: '2027-01-04T16:00:00.000Z',
    });

    expect(parsed).toEqual({
      operationId: 'op-100',
      status: NotesImportStatus.QUEUED,
      statusUrl: '/api/v1/syncnotes/operations/op-100',
      materialId: '33333333-3333-4333-8333-333333333331',
      expiresAt: new Date('2027-01-04T16:00:00.000Z'),
    });

    expect(
      extractImportAcceptedOutput({
        operationId: 'op-100',
        status: 'invalid',
        statusUrl: '/api/v1/syncnotes/operations/op-100',
      }),
    ).toBeNull();

    expect(
      extractImportAcceptedOutput({
        operationId: 'op-100',
        status: 'queued',
        statusUrl: 'javascript:alert(1)',
      }),
    ).toBeNull();
  });

  it('should extract succeeded status and materialId from resultRefs when top-level materialId is omitted', () => {
    const parsed = extractOperationStatusOutput(
      {
        operationId: 'op-100',
        status: 'succeeded',
        statusUrl: '/api/v1/syncnotes/operations/op-100',
        resultRefs: [
          {
            kind: 'material',
            resourceId: 'mat-from-result-ref',
            url: '/api/v1/syncnotes/materials/mat-from-result-ref',
          },
        ],
      },
      {
        statusUrl: '/api/v1/syncnotes/operations/op-100',
        materialId: null,
        expiresAt: null,
      },
    );

    expect(parsed).toEqual({
      operationId: 'op-100',
      status: NotesImportStatus.SUCCEEDED,
      statusUrl: '/api/v1/syncnotes/operations/op-100',
      materialId: 'mat-from-result-ref',
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
    });
  });

  it('should extract sanitized errorCode and errorMessage when operation fails and clear them otherwise', () => {
    const failed = extractOperationStatusOutput(
      {
        operationId: 'op-100',
        status: 'failed',
        statusUrl: '/api/v1/syncnotes/operations/op-100',
        error: {
          code: 'PDF_PARSE_ERROR\u0007',
          message: '  El archivo PDF está corrupto.\n ',
        },
      },
      {
        statusUrl: '/api/v1/syncnotes/operations/op-100',
        materialId: 'mat-1',
        expiresAt: null,
      },
    );

    expect(failed).toEqual({
      operationId: 'op-100',
      status: NotesImportStatus.FAILED,
      statusUrl: '/api/v1/syncnotes/operations/op-100',
      materialId: 'mat-1',
      errorCode: 'PDF_PARSE_ERROR',
      errorMessage: 'El archivo PDF está corrupto.',
      expiresAt: null,
    });

    const processing = extractOperationStatusOutput(
      {
        operationId: 'op-100',
        status: 'processing',
        statusUrl: '/api/v1/syncnotes/operations/op-100',
        error: {
          code: 'IGNORED_WHEN_NOT_FAILED',
          message: 'Should be cleared',
        },
      },
      {
        statusUrl: '/api/v1/syncnotes/operations/op-100',
        materialId: 'mat-1',
        expiresAt: null,
      },
    );

    expect(processing?.errorCode).toBeNull();
    expect(processing?.errorMessage).toBeNull();
  });

  it('should map ImportReferenceRecord to PublicImportReference without exposing ownerId or service', () => {
    const now = new Date('2026-12-28T16:00:00.000Z');
    const mapped = toPublicImportReference({
      id: '8a1c3f40-51a4-4f6a-8c3e-6b4e93db1a22',
      ownerId: '00000000-0000-4000-8000-000000000001',
      conversationId: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
      documentId: '550e8400-e29b-41d4-a716-446655440001',
      documentName: 'apuntes.pdf',
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId: 'op-100',
      statusUrl: '/api/v1/syncnotes/operations/op-100',
      materialId: 'mat-1',
      status: NotesImportStatus.QUEUED,
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    });

    expect(mapped).toEqual({
      importId: '8a1c3f40-51a4-4f6a-8c3e-6b4e93db1a22',
      documentId: '550e8400-e29b-41d4-a716-446655440001',
      documentName: 'apuntes.pdf',
      operationId: 'op-100',
      statusUrl: '/api/v1/syncnotes/operations/op-100',
      materialId: 'mat-1',
      status: NotesImportStatus.QUEUED,
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    });
    expect(Object.keys(mapped)).not.toContain('ownerId');
    expect(Object.keys(mapped)).not.toContain('service');
  });
});
