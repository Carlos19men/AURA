import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { G1OperationCategory, G1OperationId } from '../g1-catalog.constants.js';
import {
  getG1Operation,
  listAdminOperations,
  listAllG1Operations,
  listEnabledAgentTools,
  listEnabledInternalOperations,
} from './g1-operations.catalog.js';
import {
  isSafeOpaqueIdentifier,
  validateConfiguredBaseUrl,
  validateSyncacademiaImportScheduleInput,
  validateSyncacademiaImportScheduleOutput,
  validateSyncnotesImportMaterialInput,
} from './g1-validators.js';

interface OpenApiSpec {
  paths: Record<string, Record<string, { operationId?: string }>>;
}

const SAMPLE_USER: AuthenticatedUser = {
  userId: '550e8400-e29b-41d4-a716-446655440001',
  email: 'student@est.ucab.edu.ve',
  displayName: 'Student A',
  role: ChatUserRole.USER,
};

function readContractOperationIds(relativePath: string): string[] {
  const fullPath = resolve(import.meta.dirname, '../../../../..', relativePath);
  const spec = JSON.parse(readFileSync(fullPath, 'utf8')) as OpenApiSpec;
  const ids: string[] = [];
  for (const methods of Object.values(spec.paths)) {
    for (const op of Object.values(methods)) {
      if (op.operationId) {
        ids.push(op.operationId);
      }
    }
  }
  return ids;
}

describe('G1 closed operations catalog and validators', () => {
  it('should register every operationId declared in SyncAcademia and SyncNotes OpenAPI contracts', () => {
    const syncacademiaIds = readContractOperationIds('contracts/grupo1/syncacademia.openapi.json');
    const syncnotesIds = readContractOperationIds('contracts/grupo1/syncnotes.openapi.json');
    const allContractIds = [...syncacademiaIds, ...syncnotesIds].sort();

    const catalogIds = listAllG1Operations()
      .map((op) => op.operationId)
      .sort();

    expect(catalogIds).toEqual(allContractIds);
  });

  it('should strictly separate agent tools from internal and administrative operations', () => {
    const agentTools = listEnabledAgentTools();
    const internalOps = listEnabledInternalOperations();
    const adminOps = listAdminOperations();

    expect(agentTools.map((op) => op.operationId).sort()).toEqual(
      [
        G1OperationId.SYNCACADEMIA_IMPORTAR_HORARIO,
        G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
        G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
        G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
        G1OperationId.SYNCNOTES_RETIRAR_MATERIAL,
      ].sort(),
    );

    expect(internalOps.map((op) => op.operationId).sort()).toEqual(
      [
        G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
        G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
      ].sort(),
    );

    expect(adminOps.map((op) => op.operationId)).toEqual([
      G1OperationId.SYNCACADEMIA_MANTENER_REFERENCIA,
    ]);

    for (const tool of agentTools) {
      expect(tool.category).toBe(G1OperationCategory.AGENT_TOOL);
      expect(tool.agentExposed).toBe(true);
      expect(tool.enabled).toBe(true);
    }

    for (const admin of adminOps) {
      expect(admin.agentExposed).toBe(false);
      expect(admin.allowedRoles).toEqual([ChatUserRole.ADMIN]);
    }
  });

  it('should return undefined for unknown operationIds or arbitrary URLs', () => {
    expect(getG1Operation('https://evil.example/api/v1/steal')).toBeUndefined();
    expect(getG1Operation('unknown_operation')).toBeUndefined();
    expect(getG1Operation('toString')).toBeUndefined();
  });

  it('should reject arbitrary URLs, traversal paths, and forbidden keys in input validation', () => {
    expect(isSafeOpaqueIdentifier('doc-horario-2026-01')).toBe(true);
    expect(isSafeOpaqueIdentifier('https://evil.example/horario.pdf')).toBe(false);
    expect(isSafeOpaqueIdentifier('file:///etc/passwd')).toBe(false);
    expect(isSafeOpaqueIdentifier('../other-student/doc')).toBe(false);

    const urlInjection = validateSyncacademiaImportScheduleInput({
      body: {
        documentId: 'https://evil.example/horario.pdf',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
        url: 'https://evil.example/override',
        studentId: 'spoofed-student',
      },
    });
    expect(urlInjection.ok).toBe(false);
    if (!urlInjection.ok) {
      expect(urlInjection.errors.some((e) => e.includes('body.url is strictly forbidden'))).toBe(
        true,
      );
      expect(
        urlInjection.errors.some((e) => e.includes('body.studentId is strictly forbidden')),
      ).toBe(true);
      expect(urlInjection.errors.some((e) => e.includes('body.documentId'))).toBe(true);
    }
  });

  it('should inject authenticated userId as ownerId for syncnotes_incorporar_material and forbid caller ownerId', () => {
    const spoofed = validateSyncnotesImportMaterialInput(
      {
        body: {
          documentId: 'doc-apuntes-01',
          ownerId: 'foreign-owner-id',
          subjectId: 'INF-101',
          periodId: '2026-1',
          purpose: 'study_notes_import',
          fileName: 'clase1.pdf',
          fileSize: 2048,
          mediaType: 'application/pdf',
        },
      },
      SAMPLE_USER,
    );
    expect(spoofed.ok).toBe(false);

    const valid = validateSyncnotesImportMaterialInput(
      {
        body: {
          documentId: 'doc-apuntes-01',
          subjectId: 'INF-101',
          periodId: '2026-1',
          purpose: 'study_notes_import',
          fileName: 'clase1.pdf',
          fileSize: 2048,
          mediaType: 'application/pdf',
        },
      },
      SAMPLE_USER,
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.body?.ownerId).toBe(SAMPLE_USER.userId);
    }
  });

  it('should reject malformed configured base URLs and invalid upstream output payloads', () => {
    expect(validateConfiguredBaseUrl('http://localhost:3000').ok).toBe(true);
    expect(validateConfiguredBaseUrl('ftp://localhost:3000').ok).toBe(false);
    expect(validateConfiguredBaseUrl('https://user:pass@g1.internal').ok).toBe(false);
    expect(validateConfiguredBaseUrl('https://g1.internal?foo=bar').ok).toBe(false);

    const badOutput = validateSyncacademiaImportScheduleOutput({ unexpected: true });
    expect(badOutput.ok).toBe(false);
  });
});
