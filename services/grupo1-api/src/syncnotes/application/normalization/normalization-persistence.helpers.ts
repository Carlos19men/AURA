export {
  buildResultFromExistingNormalizedVersion,
  isVersionNormalized,
  resolveNormalizationSourceVersion,
} from './normalization-source-resolution.helpers.js';
export {
  createNormalizeOperationOrDeduplicate,
  tryDeduplicateByChecksumOrKey,
  tryDeduplicateByExplicitKey,
} from './normalization-deduplication.helpers.js';
export {
  markNormalizationFailed,
  persistNormalizedFragments,
  safeDeleteEmptyVersion,
} from './normalization-write.helpers.js';
