export { evaluateExtractiveConsultation } from './consultation/consultation-evaluation.js';
export { classifyUnavailableMaterialReason } from './consultation/consultation-limitations.js';
export {
  extractMeaningfulTerms,
  normalizeConsultationText,
  tokenizeNormalizedText,
} from './consultation/consultation-text.js';
export type {
  ConsultationCandidateMaterial,
  ConsultationCandidateOperation,
  ConsultationCandidateVersion,
  ConsultationSourceType,
  UnavailableConsultationMaterial,
  UnavailableMaterialReason,
  ValidatedConsultationInput,
} from './consultation/consultation.types.js';
export {
  rethrowConsultationDependencyError,
  validateConsultationInput,
} from './consultation/consultation-validation.js';
