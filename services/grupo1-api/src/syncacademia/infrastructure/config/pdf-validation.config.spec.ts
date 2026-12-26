import { BYTES_PER_MIB } from '../../../common/constants/http.constants.js';
import {
  DEFAULT_ALLOW_SCANNED_PDF,
  DEFAULT_MAX_SCHEDULE_PDF_PAGES,
  DEFAULT_MIN_SCHEDULE_PDF_PAGES,
  MAX_SCHEDULE_PDF_SIZE_MIB,
  SyncacademiaPdfEnv,
} from '../../syncacademia.constants.js';
import { resolvePdfValidationLimits } from './pdf-validation.config.js';

describe('resolvePdfValidationLimits', () => {
  it('should return safe default limits when environment variables are unset', () => {
    const limits = resolvePdfValidationLimits({});

    expect(limits).toEqual({
      maxSizeMib: MAX_SCHEDULE_PDF_SIZE_MIB,
      maxSizeBytes: MAX_SCHEDULE_PDF_SIZE_MIB * BYTES_PER_MIB,
      minPages: DEFAULT_MIN_SCHEDULE_PDF_PAGES,
      maxPages: DEFAULT_MAX_SCHEDULE_PDF_PAGES,
      allowScannedPdf: DEFAULT_ALLOW_SCANNED_PDF,
    });
  });

  it('should apply valid environment overrides when variables are configured', () => {
    const limits = resolvePdfValidationLimits({
      [SyncacademiaPdfEnv.MAX_SIZE_MIB]: '5',
      [SyncacademiaPdfEnv.MIN_PAGES]: '2',
      [SyncacademiaPdfEnv.MAX_PAGES]: '10',
      [SyncacademiaPdfEnv.ALLOW_SCANNED_PDF]: 'false',
    });

    expect(limits).toEqual({
      maxSizeMib: 5,
      maxSizeBytes: 5 * BYTES_PER_MIB,
      minPages: 2,
      maxPages: 10,
      allowScannedPdf: false,
    });
  });

  it('should fall back to defaults and preserve min <= max when values are invalid', () => {
    const limits = resolvePdfValidationLimits({
      [SyncacademiaPdfEnv.MAX_SIZE_MIB]: '-3',
      [SyncacademiaPdfEnv.MIN_PAGES]: '8',
      [SyncacademiaPdfEnv.MAX_PAGES]: '2',
      [SyncacademiaPdfEnv.ALLOW_SCANNED_PDF]: 'maybe',
    });

    expect(limits).toEqual({
      maxSizeMib: MAX_SCHEDULE_PDF_SIZE_MIB,
      maxSizeBytes: MAX_SCHEDULE_PDF_SIZE_MIB * BYTES_PER_MIB,
      minPages: 8,
      maxPages: 8,
      allowScannedPdf: DEFAULT_ALLOW_SCANNED_PDF,
    });
  });

  it('should reject trailing garbage or decimal strings when parsing integer limits', () => {
    const limits = resolvePdfValidationLimits({
      [SyncacademiaPdfEnv.MAX_SIZE_MIB]: '5abc',
      [SyncacademiaPdfEnv.MAX_PAGES]: '12.5',
      [SyncacademiaPdfEnv.MIN_PAGES]: '1e2',
    });

    expect(limits).toEqual({
      maxSizeMib: MAX_SCHEDULE_PDF_SIZE_MIB,
      maxSizeBytes: MAX_SCHEDULE_PDF_SIZE_MIB * BYTES_PER_MIB,
      minPages: DEFAULT_MIN_SCHEDULE_PDF_PAGES,
      maxPages: DEFAULT_MAX_SCHEDULE_PDF_PAGES,
      allowScannedPdf: DEFAULT_ALLOW_SCANNED_PDF,
    });
  });
});
