import { createHash } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import { extractXlsxContent } from '../../syncnotes/domain/xlsx-parser.js';
import { parseLaboratoryAvailabilityWorkbook } from '../domain/laboratory-availability.policy.js';
import {
  LABORATORY_AVAILABILITY_MAX_FILE_BYTES,
  LABORATORY_AVAILABILITY_XLSX_EXTENSION,
  LaboratoryAvailabilityErrorDetail,
} from '../laboratory-availability.constants.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ErrorCode } from '../syncacademia.constants.js';
import type { AuthenticatedActor } from './ports/actor-context.port.js';
import {
  LABORATORY_AVAILABILITY_REPOSITORY_PORT,
  type LaboratoryAvailabilityRepositoryPort,
} from './ports/laboratory-availability-repository.port.js';

/** Uploaded file input extracted from multipart form data. */
export interface UploadedLaboratoryFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/** Envelope returned after successfully importing laboratory availability. */
export interface LaboratoryAvailabilityUploadEnvelope {
  data: {
    processedRows: number;
    updatedLaboratories: number;
    freeWindowsCount: number;
    exceptionsCount: number;
    laboratories: Array<{ name: string; campus: string; freeWindowCount: number; exceptionCount: number }>;
  };
  meta: {
    requestId: string;
    generatedAt: string;
    completeness: string;
    warnings: string[];
    missingFields: string[];
  };
}

/** Application service validating and importing occupied laboratory slots from XLSX. */
@Injectable()
export class LaboratoryAvailabilityService {
  constructor(
    @Inject(LABORATORY_AVAILABILITY_REPOSITORY_PORT)
    private readonly repository: LaboratoryAvailabilityRepositoryPort,
  ) {}

  /** Validates an uploaded XLSX workbook and atomically updates laboratory free slots. */
  async uploadAvailability(
    file: UploadedLaboratoryFile | undefined,
    actor: AuthenticatedActor,
    requestId: string,
  ): Promise<LaboratoryAvailabilityUploadEnvelope> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: LaboratoryAvailabilityErrorDetail.FILE_REQUIRED,
      });
    }

    if (file.size > LABORATORY_AVAILABILITY_MAX_FILE_BYTES) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.PAYLOAD_TOO_LARGE,
        code: ErrorCode.FILE_TOO_LARGE,
        detail: LaboratoryAvailabilityErrorDetail.FILE_TOO_LARGE,
      });
    }

    const lowerName = (file.originalname ?? '').trim().toLowerCase();
    if (!lowerName.endsWith(LABORATORY_AVAILABILITY_XLSX_EXTENSION)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        code: ErrorCode.UNSUPPORTED_FORMAT,
        detail: LaboratoryAvailabilityErrorDetail.UNSUPPORTED_FORMAT,
      });
    }

    const raw = extractXlsxContent(file.buffer, { fallbackTitle: file.originalname });
    if (raw.status === 'failed') {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
        detail: LaboratoryAvailabilityErrorDetail.CORRUPT_OR_UNREADABLE,
      });
    }

    const parsed = parseLaboratoryAvailabilityWorkbook(raw);
    if (!parsed.ok) {
      const errorSummary =
        parsed.errors.length > 0
          ? ` ${parsed.errors.map((err) => `Row ${err.row} (${err.field}): ${err.message}`).join('; ')}`
          : parsed.missingHeaders && parsed.missingHeaders.length > 0
            ? ` Missing headers: ${parsed.missingHeaders.join(', ')}.`
            : '';
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
        detail: `${parsed.detail}${errorSummary}`,
      });
    }

    const now = new Date();
    const checksumSha256 = createHash('sha256').update(file.buffer).digest('hex');
    const persisted = await this.repository.replaceLaboratories({
      actorId: actor.actorId,
      fileName: file.originalname,
      checksumSha256,
      reviewedAt: now,
      laboratories: parsed.laboratories,
    });

    return {
      data: {
        processedRows: parsed.totalRows,
        updatedLaboratories: persisted.updatedLaboratories,
        freeWindowsCount: persisted.freeWindowsCount,
        exceptionsCount: persisted.exceptionsCount,
        laboratories: parsed.laboratories.map((lab) => ({
          name: lab.name,
          campus: lab.campus,
          freeWindowCount: lab.freeWindows.length,
          exceptionCount: lab.knownExceptions.length,
        })),
      },
      meta: {
        requestId,
        generatedAt: now.toISOString(),
        completeness: ResponseCompleteness.COMPLETE,
        warnings: [],
        missingFields: [],
      },
    };
  }
}
