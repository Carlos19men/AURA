import { ServiceUnavailableException } from '@nestjs/common';
import { MaterialVersionStatus, OperationStatus } from '@prisma/client';
import type { ConsultationAppliedFiltersDto } from '../../presentation/dto/consultation.dto.js';
import {
  ConsultationErrorCode,
  MAX_REPORTED_MISSING_TERMS,
  MAX_REPORTED_TERM_LENGTH,
  MAX_REPORTED_UNAVAILABLE_MATERIALS,
} from './consultation.constants.js';
import type {
  ConsultationCandidateMaterial,
  UnavailableConsultationMaterial,
  UnavailableMaterialReason,
} from './consultation.types.js';

/** Classifies why a material has no READY version available for consultation. */
export function classifyUnavailableMaterialReason(
  material: Pick<ConsultationCandidateMaterial, 'versions' | 'operations'>,
): UnavailableMaterialReason {
  const sortedVersions = [...material.versions].sort(
    (a, b) => b.versionNumber - a.versionNumber,
  );
  const latestVersion = sortedVersions[0];
  const latestOperation = material.operations?.[0];

  if (
    latestVersion?.status === MaterialVersionStatus.FAILED ||
    (!latestVersion && latestOperation?.status === OperationStatus.FAILED)
  ) {
    return 'FAILED';
  }

  if (
    latestVersion?.status === MaterialVersionStatus.PROCESSING ||
    latestOperation?.status === OperationStatus.QUEUED ||
    latestOperation?.status === OperationStatus.PROCESSING
  ) {
    return 'PROCESSING';
  }

  if (
    sortedVersions.some(
      (version) => version.status === MaterialVersionStatus.FAILED,
    )
  ) {
    return 'FAILED';
  }

  if (
    sortedVersions.some(
      (version) => version.status === MaterialVersionStatus.PROCESSING,
    )
  ) {
    return 'PROCESSING';
  }

  return 'NO_READY_VERSION';
}

/** Builds a 503 exception describing unavailable authorized sources. */
export function createSourceUnavailableException(
  unavailableMaterials: readonly UnavailableConsultationMaterial[],
  appliedFilters: ConsultationAppliedFiltersDto,
): ServiceUnavailableException {
  const summary = formatUnavailableMaterialsSummary(unavailableMaterials);
  const scope = formatAppliedFiltersScope(appliedFilters);
  const scopeSuffix = scope ? ` (${scope})` : '';

  const message =
    appliedFilters.materialId !== null
      ? `La fuente del material solicitado no está disponible para consulta${scopeSuffix}: ${summary}.`
      : `Ninguna fuente autorizada en el alcance consultado está disponible en estado READY${scopeSuffix}: ${summary}.`;

  return new ServiceUnavailableException({
    code: ConsultationErrorCode.SOURCE_UNAVAILABLE,
    message,
  });
}

/** Formats the limitation message when no READY materials exist in scope. */
export function buildNoMaterialsLimitation(
  appliedFilters: ConsultationAppliedFiltersDto,
): string {
  const scope = formatAppliedFiltersScope(appliedFilters);
  if (!scope) {
    return 'No se encontraron materiales autorizados con contenido en estado READY para el alcance consultado.';
  }
  return `No se encontraron materiales autorizados con contenido en estado READY para el alcance consultado (${scope}).`;
}

/** Formats the limitation message listing terms missing from the materials. */
export function buildMissingTermsLimitation(terms: readonly string[]): string {
  const formatted = formatReportedTerms(terms);
  return `Información faltante en el material autorizado para los términos consultados: ${formatted}.`;
}

/** Formats the limitation message when only part of the query terms match. */
export function buildPartialTermCoverageLimitation(
  uncoveredTerms: readonly string[],
): string {
  const formatted = formatReportedTerms(uncoveredTerms);
  return `Cobertura parcial: los materiales autorizados respaldan solo parte de la pregunta; falta evidencia verificable para: ${formatted}.`;
}

/** Formats the limitation message when some materials in scope are unavailable. */
export function buildPartialUnavailableSourcesLimitation(
  unavailableMaterials: readonly UnavailableConsultationMaterial[],
): string {
  const count = unavailableMaterials.length;
  const noun =
    count === 1
      ? '1 material autorizado en el alcance no está disponible'
      : `${count} materiales autorizados en el alcance no están disponibles`;
  const summary = formatUnavailableMaterialsSummary(unavailableMaterials);
  return `Cobertura parcial: ${noun} para consulta (${summary}); la respuesta puede estar incompleta.`;
}

function formatUnavailableMaterialsSummary(
  unavailableMaterials: readonly UnavailableConsultationMaterial[],
): string {
  const shown = unavailableMaterials
    .slice(0, MAX_REPORTED_UNAVAILABLE_MATERIALS)
    .map(
      (item) =>
        `"${item.title}" [${describeUnavailableReason(item.reason)}]`,
    );
  const remaining =
    unavailableMaterials.length - MAX_REPORTED_UNAVAILABLE_MATERIALS;
  if (remaining > 0) {
    shown.push(`y ${remaining} más`);
  }
  return shown.join(', ');
}

function describeUnavailableReason(reason: UnavailableMaterialReason): string {
  switch (reason) {
    case 'FAILED':
      return 'fallo en procesamiento de fuente';
    case 'PROCESSING':
      return 'fuente en procesamiento';
    case 'NO_READY_VERSION':
      return 'sin versión READY disponible';
  }
}

function formatAppliedFiltersScope(
  appliedFilters: ConsultationAppliedFiltersDto,
): string {
  const parts: string[] = [];
  if (appliedFilters.subjectId) {
    parts.push(`subjectId=${appliedFilters.subjectId}`);
  }
  if (appliedFilters.periodId) {
    parts.push(`periodId=${appliedFilters.periodId}`);
  }
  if (appliedFilters.materialId) {
    parts.push(`materialId=${appliedFilters.materialId}`);
  }
  return parts.join(', ');
}

function formatReportedTerms(terms: readonly string[]): string {
  const shown = terms.slice(0, MAX_REPORTED_MISSING_TERMS).map((term) =>
    term.length > MAX_REPORTED_TERM_LENGTH
      ? `${term.slice(0, MAX_REPORTED_TERM_LENGTH)}...`
      : term,
  );
  const remaining = terms.length - MAX_REPORTED_MISSING_TERMS;
  if (remaining > 0) {
    shown.push(`y ${remaining} término(s) adicional(es)`);
  }
  return shown.join(', ');
}
