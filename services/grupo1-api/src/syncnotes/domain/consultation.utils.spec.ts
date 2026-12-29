import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  Prisma,
  SourceType,
} from '@prisma/client';
import {
  classifyUnavailableMaterialReason,
  evaluateExtractiveConsultation,
  extractMeaningfulTerms,
  normalizeConsultationText,
  rethrowConsultationDependencyError,
  validateConsultationInput,
  type ConsultationCandidateMaterial,
} from './consultation.utils.js';
import {
  DEFAULT_MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_QUESTION_LENGTH,
} from '../presentation/dto/consultation.dto.js';

function makeCandidateMaterial(
  overrides: Partial<ConsultationCandidateMaterial> & {
    blocks?: Array<{
      id?: string;
      ordinal: number;
      blockType: ContentBlockType;
      text: string;
      sourceLocator: Record<string, unknown> | string;
    }>;
    versionId?: string;
    versionNumber?: number;
    versionStatus?: MaterialVersionStatus;
  },
): ConsultationCandidateMaterial {
  const materialId = overrides.id ?? randomUUID();
  const ownerId = overrides.ownerId ?? randomUUID();
  const versionId = overrides.versionId ?? randomUUID();
  const versionNumber = overrides.versionNumber ?? 1;
  const now = new Date('2026-12-12T10:00:00.000Z');

  return {
    id: materialId,
    ownerId,
    subjectId: overrides.subjectId ?? 'subject-calculo-1',
    periodId: overrides.periodId ?? 'period-2026-1',
    title: overrides.title ?? 'Apuntes de Cálculo I',
    status: overrides.status ?? MaterialStatus.ACTIVE,
    owner: overrides.owner ?? {
      id: ownerId,
      externalId: 'student-owner-01',
      displayName: 'Estudiante Propietario',
    },
    sources: overrides.sources ?? [
      {
        id: randomUUID(),
        sourceType: SourceType.EXTERNAL_REFERENCE,
        reference: 'doc-calculo-01',
        label: 'pdf',
        metadata: {
          format: 'pdf',
          fileName: 'apuntes-calculo-1.pdf',
          fileSize: 4096,
          purpose: 'study',
          mediaType: 'application/pdf',
          extension: '.pdf',
        },
        createdAt: now,
      },
    ],
    versions: overrides.versions ?? [
      {
        id: versionId,
        materialId,
        versionNumber,
        status: overrides.versionStatus ?? MaterialVersionStatus.READY,
        blocks: (overrides.blocks ?? []).map((block) => ({
          id: block.id ?? randomUUID(),
          versionId,
          ordinal: block.ordinal,
          blockType: block.blockType,
          text: block.text,
          sourceLocator: block.sourceLocator,
          createdAt: now,
        })),
      },
    ],
    operations: overrides.operations,
  };
}

describe('consultation.utils', () => {
  describe('validateConsultationInput', () => {
    it('should accept valid boundary questions when length is 1 or 2000 characters', () => {
      const minResult = validateConsultationInput({ question: 'x' });
      expect(minResult).toEqual({
        question: 'x',
        subjectId: undefined,
        periodId: undefined,
        materialId: undefined,
        maxCitations: DEFAULT_MAX_CONSULTATION_CITATIONS,
        ownerId: undefined,
      });

      const exactMax = 'a'.repeat(MAX_CONSULTATION_QUESTION_LENGTH);
      const maxResult = validateConsultationInput({
        question: exactMax,
        subjectId: ' subject-1 ',
        periodId: ' period-1 ',
        materialId: '00000000-0000-4000-8000-000000000001',
        maxCitations: 3,
        ownerId: 'owner-ext-1',
      });
      expect(maxResult.question).toHaveLength(MAX_CONSULTATION_QUESTION_LENGTH);
      expect(maxResult.subjectId).toBe('subject-1');
      expect(maxResult.periodId).toBe('period-1');
      expect(maxResult.materialId).toBe('00000000-0000-4000-8000-000000000001');
      expect(maxResult.maxCitations).toBe(3);
      expect(maxResult.ownerId).toBe('owner-ext-1');
    });

    it('should reject questions with 422 when empty, whitespace-only, missing, non-string, or >2000 chars', () => {
      const invalidPayloads: unknown[] = [
        null,
        undefined,
        [],
        {},
        { question: '' },
        { question: '   \n\t  ' },
        { question: 42 },
        { question: ['teorema'] },
        { question: 'a'.repeat(MAX_CONSULTATION_QUESTION_LENGTH + 1) },
        { question: ` ${'a'.repeat(MAX_CONSULTATION_QUESTION_LENGTH)} ` },
      ];

      for (const payload of invalidPayloads) {
        expect(() => validateConsultationInput(payload)).toThrowError(
          UnprocessableEntityException,
        );
      }
    });

    it('should reject optional filters and maxCitations with 422 when invalid', () => {
      expect(() =>
        validateConsultationInput({ question: 'teorema', subjectId: '   ' }),
      ).toThrowError(UnprocessableEntityException);
      expect(() =>
        validateConsultationInput({
          question: 'teorema',
          periodId: 'p'.repeat(129),
        }),
      ).toThrowError(UnprocessableEntityException);
      expect(() =>
        validateConsultationInput({ question: 'teorema', materialId: 123 }),
      ).toThrowError(UnprocessableEntityException);
      expect(() =>
        validateConsultationInput({ question: 'teorema', maxCitations: 0 }),
      ).toThrowError(UnprocessableEntityException);
      expect(() =>
        validateConsultationInput({ question: 'teorema', maxCitations: 11 }),
      ).toThrowError(UnprocessableEntityException);
      expect(() =>
        validateConsultationInput({ question: 'teorema', maxCitations: 2.5 }),
      ).toThrowError(UnprocessableEntityException);
      expect(() =>
        validateConsultationInput({ question: 'teorema', ownerId: 999 }),
      ).toThrowError(UnprocessableEntityException);
    });
  });

  describe('normalizeConsultationText and extractMeaningfulTerms', () => {
    it('should strip Spanish diacritics, lowercase, and filter stopwords deterministically when normalizing consultation text', () => {
      expect(normalizeConsultationText('¿Qué es la Derivación y Cálculo?')).toBe(
        '¿que es la derivacion y calculo?',
      );
      expect(
        extractMeaningfulTerms('¿Qué explica el teorema fundamental del cálculo?'),
      ).toEqual(['teorema', 'fundamental', 'calculo']);
      expect(extractMeaningfulTerms('¿Qué es esto?')).toEqual([]);
      expect(extractMeaningfulTerms('??? !!!')).toEqual([]);
      expect(extractMeaningfulTerms('x')).toEqual(['x']);
    });
  });

  describe('evaluateExtractiveConsultation', () => {
    it('should return answered with full citation traceability and extractive text when question is supported', () => {
      const blockId = randomUUID();
      const versionId = randomUUID();
      const materialId = randomUUID();
      const ownerId = randomUUID();
      const locatorObj = {
        normalized: true,
        schemaVersion: 1,
        format: 'pdf',
        page: 2,
        blockIndexOnPage: 3,
        localizer: 'page:2#block:3',
        locator: 'page 2, block 3',
        kind: 'paragraph',
        documentId: 'doc-calculo-01',
      };

      const material = makeCandidateMaterial({
        id: materialId,
        ownerId,
        versionId,
        versionNumber: 2,
        title: 'Guía Integral de Cálculo',
        owner: {
          id: ownerId,
          externalId: 'prof-maria-01',
          displayName: 'Prof. María',
        },
        blocks: [
          {
            id: blockId,
            ordinal: 0,
            blockType: ContentBlockType.TEXT,
            text: 'El teorema fundamental del cálculo relaciona la derivación con la integración definida.',
            sourceLocator: locatorObj,
          },
          {
            ordinal: 1,
            blockType: ContentBlockType.TEXT,
            text: 'Las matrices ortogonales preservan el producto escalar euclidiano.',
            sourceLocator: { page: 5, blockIndexOnPage: 1 },
          },
        ],
      });

      const result = evaluateExtractiveConsultation({
        question: '¿Qué relaciona el teorema fundamental del cálculo?',
        appliedFilters: {
          subjectId: 'subject-calculo-1',
          periodId: null,
          materialId: null,
        },
        materials: [material],
        maxCitations: 5,
      });

      expect(result.answerStatus).toBe('answered');
      expect(result.limitations).toEqual([]);
      expect(result.citations).toHaveLength(1);
      expect(result.citations[0]).toMatchObject({
        materialId,
        fragmentId: blockId,
        blockId,
        versionId,
        versionNumber: 2,
        sourceVersion: 2,
        ownerId,
        ownerExternalId: 'prof-maria-01',
        ownerDisplayName: 'Prof. María',
        authorId: 'prof-maria-01',
        title: 'Guía Integral de Cálculo',
        ordinal: 0,
        blockType: 'TEXT',
        kind: 'paragraph',
        locator: 'page:2#block:3',
        sourceLocator: locatorObj,
        url: `/api/v1/syncnotes/materials/${materialId}/content?versionNumber=2`,
        contentUrl: `/api/v1/syncnotes/materials/${materialId}/content?versionNumber=2`,
        documentId: 'doc-calculo-01',
        excerpt:
          'El teorema fundamental del cálculo relaciona la derivación con la integración definida.',
      });
      expect(result.answer).toContain(
        'El teorema fundamental del cálculo relaciona la derivación con la integración definida.',
      );
      expect(result.answer).not.toContain('matrices ortogonales');
    });

    it('should match code indentation and XLSX formula/sheet metadata accurately when consulting CODE or FORMULA blocks', () => {
      const codeText =
        'def trapecio(f, a, b):\n    return (b - a) * (f(a) + f(b)) / 2';
      const pdfMat = makeCandidateMaterial({
        title: 'Métodos Numéricos',
        blocks: [
          {
            ordinal: 0,
            blockType: ContentBlockType.CODE,
            text: codeText,
            sourceLocator: {
              format: 'pdf',
              page: 3,
              blockIndexOnPage: 1,
              kind: 'code',
              language: 'python',
              heading: 'Método del trapecio',
              localizer: 'page:3#block:1',
            },
          },
        ],
      });

      const xlsxMat = makeCandidateMaterial({
        title: 'Hoja de Evaluaciones',
        blocks: [
          {
            ordinal: 0,
            blockType: ContentBlockType.FORMULA,
            text: '=SUM(B3:C3) [cached=19]',
            sourceLocator: {
              format: 'xlsx',
              sheetName: 'Evaluaciones',
              range: 'A3:D3',
              sheetRange: 'Evaluaciones!A3:D3',
              localizer: 'sheet:Evaluaciones!A3:D3',
              kind: 'math',
            },
          },
        ],
      });

      const codeAnswer = evaluateExtractiveConsultation({
        question: '¿Cómo se implementa el método del trapecio en Python?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [pdfMat, xlsxMat],
        maxCitations: 5,
      });
      expect(codeAnswer.answerStatus).toBe('answered');
      expect(codeAnswer.citations[0]?.blockType).toBe('CODE');
      expect(codeAnswer.citations[0]?.excerpt).toBe(codeText);
      expect(codeAnswer.citations[0]?.locator).toBe('page:3#block:1');

      const formulaAnswer = evaluateExtractiveConsultation({
        question: '¿Cuál es la fórmula =SUM(B3:C3) en Evaluaciones?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [pdfMat, xlsxMat],
        maxCitations: 5,
      });
      expect(formulaAnswer.answerStatus).toBe('answered');
      expect(formulaAnswer.citations[0]?.blockType).toBe('FORMULA');
      expect(formulaAnswer.citations[0]?.locator).toBe(
        'sheet:Evaluaciones!A3:D3',
      );
      expect(formulaAnswer.citations[0]?.excerpt).toBe(
        '=SUM(B3:C3) [cached=19]',
      );
    });

    it('should return insufficient_evidence with empty citations and limitations when evidence is absent or irrelevant', () => {
      const material = makeCandidateMaterial({
        blocks: [
          {
            ordinal: 0,
            blockType: ContentBlockType.TEXT,
            text: 'El teorema fundamental del cálculo relaciona derivación e integración.',
            sourceLocator: { page: 1, blockIndexOnPage: 1 },
          },
        ],
      });

      const unrelated = evaluateExtractiveConsultation({
        question: '¿Cuáles son las etapas de la fotosíntesis clorofílica?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [material],
        maxCitations: 5,
      });
      expect(unrelated.answerStatus).toBe('insufficient_evidence');
      expect(unrelated.citations).toEqual([]);
      expect(unrelated.limitations.length).toBeGreaterThanOrEqual(1);

      const emptyCorpus = evaluateExtractiveConsultation({
        question: '¿Qué es una integral?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [],
        maxCitations: 5,
      });
      expect(emptyCorpus.answerStatus).toBe('insufficient_evidence');
      expect(emptyCorpus.citations).toEqual([]);
      expect(emptyCorpus.limitations.length).toBeGreaterThanOrEqual(1);

      const stopwordOnly = evaluateExtractiveConsultation({
        question: '¿Qué es esto?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [material],
        maxCitations: 5,
      });
      expect(stopwordOnly.answerStatus).toBe('insufficient_evidence');
      expect(stopwordOnly.citations).toEqual([]);
      expect(stopwordOnly.limitations.length).toBeGreaterThanOrEqual(1);
    });

    it('should ignore non-ACTIVE materials, non-READY versions, and superseded READY versions when evaluating consultation', () => {
      const materialId = randomUUID();
      const v1Id = randomUUID();
      const v2Id = randomUUID();
      const v3Id = randomUUID();
      const now = new Date('2026-12-12T10:00:00.000Z');

      const versionedMaterial = makeCandidateMaterial({
        id: materialId,
        versions: [
          {
            id: v1Id,
            materialId,
            versionNumber: 1,
            status: MaterialVersionStatus.READY,
            blocks: [
              {
                id: randomUUID(),
                versionId: v1Id,
                ordinal: 0,
                blockType: ContentBlockType.TEXT,
                text: 'Texto obsoleto de entropía versión uno.',
                sourceLocator: { page: 1 },
                createdAt: now,
              },
            ],
          },
          {
            id: v2Id,
            materialId,
            versionNumber: 2,
            status: MaterialVersionStatus.READY,
            blocks: [
              {
                id: randomUUID(),
                versionId: v2Id,
                ordinal: 0,
                blockType: ContentBlockType.TEXT,
                text: 'La entropía mide el desorden termodinámico en la versión dos.',
                sourceLocator: { page: 1, blockIndexOnPage: 1 },
                createdAt: now,
              },
            ],
          },
          {
            id: v3Id,
            materialId,
            versionNumber: 3,
            status: MaterialVersionStatus.FAILED,
            blocks: [
              {
                id: randomUUID(),
                versionId: v3Id,
                ordinal: 0,
                blockType: ContentBlockType.TEXT,
                text: 'Entropía corrupta versión tres fallida.',
                sourceLocator: { page: 1 },
                createdAt: now,
              },
            ],
          },
        ],
      });

      const revokedMaterial = makeCandidateMaterial({
        status: MaterialStatus.REVOKED,
        blocks: [
          {
            ordinal: 0,
            blockType: ContentBlockType.TEXT,
            text: 'Entropía en material revocado.',
            sourceLocator: { page: 1 },
          },
        ],
      });

      const result = evaluateExtractiveConsultation({
        question: '¿Qué mide la entropía?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [versionedMaterial, revokedMaterial],
        maxCitations: 5,
      });

      expect(result.answerStatus).toBe('answered');
      expect(result.citations).toHaveLength(1);
      expect(result.citations[0]?.versionId).toBe(v2Id);
      expect(result.citations[0]?.versionNumber).toBe(2);
      expect(result.citations[0]?.excerpt).toContain('versión dos');
    });

    it('should produce identical deterministic ranking and fallback locator when input order varies', () => {
      const matA = makeCandidateMaterial({
        id: '00000000-0000-4000-8000-00000000000a',
        title: 'Algoritmos A',
        blocks: [
          {
            id: '00000000-0000-4000-8000-00000000010a',
            ordinal: 0,
            blockType: ContentBlockType.TEXT,
            text: 'La búsqueda binaria tiene complejidad logarítmica.',
            sourceLocator: {},
          },
        ],
      });
      const matB = makeCandidateMaterial({
        id: '00000000-0000-4000-8000-00000000000b',
        title: 'Algoritmos B',
        blocks: [
          {
            id: '00000000-0000-4000-8000-00000000010b',
            ordinal: 0,
            blockType: ContentBlockType.TEXT,
            text: 'La búsqueda binaria tiene complejidad logarítmica.',
            sourceLocator: { page: 4, blockIndexOnPage: 2 },
          },
        ],
      });

      const res1 = evaluateExtractiveConsultation({
        question: '¿Cuál es la complejidad de la búsqueda binaria?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [matA, matB],
        maxCitations: 5,
      });
      const res2 = evaluateExtractiveConsultation({
        question: '¿Cuál es la complejidad de la búsqueda binaria?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [matB, matA],
        maxCitations: 5,
      });

      expect(res1).toEqual(res2);
      expect(res1.citations.map((c) => c.materialId)).toEqual([
        matA.id,
        matB.id,
      ]);
      expect(res1.citations[0]?.locator).toBe('block:0');
      expect(res1.citations[1]?.locator).toBe('page:4#block:2');
    });

    it('should declare explicit missing-term limitations, empty citations, and no fabricated answer when unsupported or weakly overlapping (SN-14)', () => {
      const material = makeCandidateMaterial({
        title: 'Apuntes de Cálculo I',
        blocks: [
          {
            ordinal: 0,
            blockType: ContentBlockType.TEXT,
            text: 'En cálculo integral usamos una constante arbitraria al hallar primitivas.',
            sourceLocator: { page: 1, blockIndexOnPage: 1 },
          },
        ],
      });

      const unsupported = evaluateExtractiveConsultation({
        question: '¿Cuáles son las etapas de la fotosíntesis clorofílica?',
        appliedFilters: {
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          materialId: null,
        },
        materials: [material],
        maxCitations: 5,
      });
      expect(unsupported.answerStatus).toBe('insufficient_evidence');
      expect(unsupported.citations).toEqual([]);
      expect(unsupported.answer).not.toContain('fotosíntesis');
      expect(unsupported.limitations.length).toBeGreaterThanOrEqual(2);
      expect(
        unsupported.limitations.some(
          (item) =>
            item.includes('fotosintesis') && item.includes('clorofilica'),
        ),
      ).toBe(true);

      // Weak incidental overlap on long unrelated question (2 of 9 terms < 0.25 coverage)
      const weakOverlap = evaluateExtractiveConsultation({
        question:
          '¿Cuál es la constante de Planck en la ecuación de Schrödinger para un átomo de hidrógeno en el cálculo cuántico?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [material],
        maxCitations: 5,
      });
      expect(weakOverlap.answerStatus).toBe('insufficient_evidence');
      expect(weakOverlap.citations).toEqual([]);
      expect(weakOverlap.limitations.length).toBeGreaterThanOrEqual(1);
      expect(weakOverlap.answer).not.toContain('Planck');

      // Empty authorized corpus includes applied scope filters in limitation
      const emptyFiltered = evaluateExtractiveConsultation({
        question: '¿Qué es una integral?',
        appliedFilters: {
          subjectId: 'subject-historia',
          periodId: 'period-2026-2',
          materialId: null,
        },
        materials: [],
        maxCitations: 5,
      });
      expect(emptyFiltered.answerStatus).toBe('insufficient_evidence');
      expect(emptyFiltered.citations).toEqual([]);
      expect(emptyFiltered.limitations).toHaveLength(1);
      expect(emptyFiltered.limitations[0]).toContain('subject-historia');
      expect(emptyFiltered.limitations[0]).toContain('period-2026-2');

      // READY material with only blank/whitespace blocks returns insufficient_evidence with empty citations
      const blankReadyMaterial = makeCandidateMaterial({
        title: 'Documento Sin Texto Extraíble',
        blocks: [
          {
            ordinal: 0,
            blockType: ContentBlockType.TEXT,
            text: '   \n\t  ',
            sourceLocator: { page: 1 },
          },
        ],
      });
      const blankResult = evaluateExtractiveConsultation({
        question: '¿Qué dice el documento?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [blankReadyMaterial],
        maxCitations: 5,
      });
      expect(blankResult.answerStatus).toBe('insufficient_evidence');
      expect(blankResult.citations).toEqual([]);
      expect(blankResult.limitations.length).toBeGreaterThanOrEqual(1);
      expect(blankResult.limitations[0]).toContain('bloques de texto');
    });

    it('should throw 503 SOURCE_UNAVAILABLE when all authorized sources in scope or targeted materialId are unavailable (SN-14)', () => {
      const failedMaterial = makeCandidateMaterial({
        id: '00000000-0000-4000-8000-0000000000f1',
        title: 'Guía con Extracción Fallida',
        versionStatus: MaterialVersionStatus.FAILED,
        blocks: [],
      });
      const processingMaterial = makeCandidateMaterial({
        id: '00000000-0000-4000-8000-0000000000f2',
        title: 'Guía en Procesamiento',
        versions: [],
        operations: [
          {
            id: randomUUID(),
            status: OperationStatus.QUEUED,
            errorCode: null,
            errorMessage: null,
          },
        ],
      });
      const bareMaterial = makeCandidateMaterial({
        id: '00000000-0000-4000-8000-0000000000f3',
        title: 'Material Sin Versión',
        versions: [],
      });

      expect(classifyUnavailableMaterialReason(failedMaterial)).toBe('FAILED');
      expect(classifyUnavailableMaterialReason(processingMaterial)).toBe(
        'PROCESSING',
      );
      expect(classifyUnavailableMaterialReason(bareMaterial)).toBe(
        'NO_READY_VERSION',
      );

      for (const candidate of [
        failedMaterial,
        processingMaterial,
        bareMaterial,
      ]) {
        let thrown: unknown;
        try {
          evaluateExtractiveConsultation({
            question: '¿Qué explica la guía?',
            appliedFilters: {
              subjectId: 'subject-calculo-1',
              periodId: null,
              materialId: candidate.id,
            },
            materials: [candidate],
            maxCitations: 5,
          });
        } catch (err) {
          thrown = err;
        }

        expect(thrown).toBeInstanceOf(ServiceUnavailableException);
        expect(
          (thrown as ServiceUnavailableException).getResponse(),
        ).toMatchObject({
          code: 'SOURCE_UNAVAILABLE',
        });
      }
    });

    it('should support partial coverage with citations and explicit limitations when some authorized sources are unavailable or only part of the question is covered (SN-14)', () => {
      const readyMat = makeCandidateMaterial({
        id: '00000000-0000-4000-8000-0000000000a1',
        title: 'Apuntes de Cálculo I',
        blocks: [
          {
            ordinal: 0,
            blockType: ContentBlockType.TEXT,
            text: 'El teorema fundamental del cálculo relaciona derivación e integración definida.',
            sourceLocator: { page: 1, blockIndexOnPage: 1 },
          },
        ],
      });
      const failedMat = makeCandidateMaterial({
        id: '00000000-0000-4000-8000-0000000000b2',
        title: 'Laboratorio Fallido',
        versionStatus: MaterialVersionStatus.FAILED,
        blocks: [],
      });
      const processingMat = makeCandidateMaterial({
        id: '00000000-0000-4000-8000-0000000000b3',
        title: 'Ejercicios en Cola',
        versionStatus: MaterialVersionStatus.PROCESSING,
        blocks: [],
      });

      // 1. Mixed availability with supported READY citation -> answered + partial coverage limitation
      const mixedAnswered1 = evaluateExtractiveConsultation({
        question: '¿Qué relaciona el teorema fundamental del cálculo?',
        appliedFilters: {
          subjectId: 'subject-calculo-1',
          periodId: null,
          materialId: null,
        },
        materials: [processingMat, readyMat, failedMat],
        maxCitations: 5,
      });
      const mixedAnswered2 = evaluateExtractiveConsultation({
        question: '¿Qué relaciona el teorema fundamental del cálculo?',
        appliedFilters: {
          subjectId: 'subject-calculo-1',
          periodId: null,
          materialId: null,
        },
        materials: [failedMat, processingMat, readyMat],
        maxCitations: 5,
      });

      expect(mixedAnswered1).toEqual(mixedAnswered2);
      expect(mixedAnswered1.answerStatus).toBe('answered');
      expect(mixedAnswered1.citations).toHaveLength(1);
      expect(mixedAnswered1.citations[0]?.materialId).toBe(readyMat.id);
      expect(mixedAnswered1.limitations.length).toBeGreaterThanOrEqual(1);
      expect(mixedAnswered1.limitations[0]).toContain('Cobertura parcial');
      expect(mixedAnswered1.limitations[0]).toContain('Laboratorio Fallido');
      expect(mixedAnswered1.limitations[0]).toContain('Ejercicios en Cola');

      // 2. Mixed availability with NO match in READY material -> insufficient_evidence + empty citations + both limitations
      const mixedInsufficient = evaluateExtractiveConsultation({
        question: '¿Qué describe la ecuación de Navier-Stokes?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [readyMat, failedMat],
        maxCitations: 5,
      });
      expect(mixedInsufficient.answerStatus).toBe('insufficient_evidence');
      expect(mixedInsufficient.citations).toEqual([]);
      expect(mixedInsufficient.limitations.length).toBeGreaterThanOrEqual(3);
      expect(
        mixedInsufficient.limitations.some((item) =>
          item.includes('Laboratorio Fallido'),
        ),
      ).toBe(true);
      expect(
        mixedInsufficient.limitations.some(
          (item) => item.includes('navier') && item.includes('stokes'),
        ),
      ).toBe(true);

      // 3. Compound multi-part question partially supported by READY material -> answered + citation + partial coverage limitation
      const partialQuestion = evaluateExtractiveConsultation({
        question:
          '¿Qué relaciona el teorema fundamental del cálculo y cómo funciona la transformada de Laplace?',
        appliedFilters: { subjectId: null, periodId: null, materialId: null },
        materials: [readyMat],
        maxCitations: 5,
      });
      expect(partialQuestion.answerStatus).toBe('answered');
      expect(partialQuestion.citations).toHaveLength(1);
      expect(partialQuestion.citations[0]?.materialId).toBe(readyMat.id);
      expect(partialQuestion.answer).not.toContain('Laplace');
      expect(partialQuestion.limitations).toHaveLength(1);
      expect(partialQuestion.limitations[0]).toContain('Cobertura parcial');
      expect(partialQuestion.limitations[0]).toContain('transformada');
      expect(partialQuestion.limitations[0]).toContain('laplace');
    });
  });

  describe('rethrowConsultationDependencyError (SN-14)', () => {
    it('should preserve HttpException, map Prisma unavailability errors to 503 DEPENDENCY_UNAVAILABLE, and propagate unexpected Errors when rethrowing dependency errors', () => {
      const forbidden = new ForbiddenException({
        code: 'MATERIAL_NOT_AUTHORIZED',
        message: 'Forbidden',
      });
      expect(() => rethrowConsultationDependencyError(forbidden)).toThrow(
        forbidden,
      );

      const prismaInitErr = new Prisma.PrismaClientInitializationError(
        'Can not reach database server',
        '6.19.1',
      );
      let mappedInit: unknown;
      try {
        rethrowConsultationDependencyError(prismaInitErr);
      } catch (err) {
        mappedInit = err;
      }
      expect(mappedInit).toBeInstanceOf(ServiceUnavailableException);
      expect(
        (mappedInit as ServiceUnavailableException).getResponse(),
      ).toMatchObject({
        code: 'DEPENDENCY_UNAVAILABLE',
      });

      const prismaTimeoutErr = new Prisma.PrismaClientKnownRequestError(
        'Timed out fetching a new connection from the connection pool',
        { code: 'P2024', clientVersion: '6.19.1' },
      );
      let mappedTimeout: unknown;
      try {
        rethrowConsultationDependencyError(prismaTimeoutErr);
      } catch (err) {
        mappedTimeout = err;
      }
      expect(mappedTimeout).toBeInstanceOf(ServiceUnavailableException);
      expect(
        (mappedTimeout as ServiceUnavailableException).getResponse(),
      ).toMatchObject({
        code: 'DEPENDENCY_UNAVAILABLE',
      });

      const genericError = new Error('Simulated database outage');
      expect(() => rethrowConsultationDependencyError(genericError)).toThrow(
        genericError,
      );
    });
  });
});
