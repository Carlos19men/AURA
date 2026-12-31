import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import {
  decodeAcademicResourceCursor,
  encodeAcademicResourceCursor,
  mapPersistedResourceToItem,
} from '../domain/academic-resource.mapper.js';
import type {
  AcademicResourceListResponse,
  AcademicResourceQueryFilter,
} from '../domain/academic-resource.types.js';
import { AcademicResourceKind } from '../domain/syncacademia.enums.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import {
  ErrorCode,
  POSITIVE_INTEGER_PATTERN,
  ResourceCatalogDefaults,
  SyncacademiaErrorDetail,
  UNSAFE_DOCUMENT_SCHEME_PATTERN,
} from '../syncacademia.constants.js';
import {
  ACADEMIC_RESOURCE_REPOSITORY_PORT,
  type AcademicResourceRepositoryPort,
} from './ports/academic-resource-repository.port.js';

/** Injection token for an optional clock provider used to evaluate date validity. */
export const SYNCACADEMIA_CLOCK_PORT = Symbol('SYNCACADEMIA_CLOCK_PORT');

/** Clock function returning the current instant. */
export type ClockProvider = () => Date;

const ALLOWED_KINDS = new Set<string>(Object.values(AcademicResourceKind));

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** Raw query parameters accepted by AcademicResourcesService.listResources(). */
export interface ListAcademicResourcesQueryInput {
  kind?: string;
  campus?: string;
  capability?: string;
  limit?: string | number;
  cursor?: string;
}

/**
 * Application service serving read-only institutional academic resources
 * with deterministic pagination, filter validation, and source traceability.
 */
@Injectable()
export class AcademicResourcesService {
  constructor(
    @Inject(ACADEMIC_RESOURCE_REPOSITORY_PORT)
    private readonly repository: AcademicResourceRepositoryPort,
    @Optional()
    @Inject(SYNCACADEMIA_CLOCK_PORT)
    private readonly clock: ClockProvider = () => new Date(),
  ) {}

  async listResources(
    query: ListAcademicResourcesQueryInput,
    requestId: string,
  ): Promise<AcademicResourceListResponse> {
    const filter = this.normalizeAndValidateQuery(query);
    const page = await this.repository.findResources(filter);
    const now = this.clock();

    const warningsSet = new Set<string>();
    const missingFieldsSet = new Set<string>();
    const items = page.items.map((record) => {
      const mapped = mapPersistedResourceToItem(record, now);
      for (const warning of mapped.warnings) {
        warningsSet.add(warning);
      }
      for (const missingField of mapped.missingFields) {
        missingFieldsSet.add(missingField);
      }
      return mapped.item;
    });

    const lastPersisted = page.items[page.items.length - 1];
    const nextCursor =
      page.hasMore && lastPersisted
        ? encodeAcademicResourceCursor(
            { name: lastPersisted.name, id: lastPersisted.id },
            {
              kind: filter.kind,
              campus: filter.campus,
              capability: filter.capability,
            },
          )
        : null;

    const warnings = Array.from(warningsSet);
    const missingFields = Array.from(missingFieldsSet);
    const completeness =
      warnings.length > 0 || missingFields.length > 0
        ? ResponseCompleteness.PARTIAL
        : ResponseCompleteness.COMPLETE;

    return {
      data: {
        items,
        page: {
          nextCursor,
        },
      },
      meta: {
        requestId,
        generatedAt: new Date().toISOString(),
        completeness,
        warnings,
        missingFields,
      },
    };
  }

  private normalizeAndValidateQuery(
    query: ListAcademicResourcesQueryInput,
  ): AcademicResourceQueryFilter {
    let kind: AcademicResourceKind | undefined;
    if (query.kind !== undefined) {
      if (typeof query.kind !== 'string' || !ALLOWED_KINDS.has(query.kind)) {
        throw new SyncacademiaProblemException({
          status: HttpStatus.BAD_REQUEST,
          code: ErrorCode.BAD_REQUEST,
          detail: SyncacademiaErrorDetail.INVALID_RESOURCE_QUERY,
        });
      }
      kind = query.kind as AcademicResourceKind;
    }

    const campus = this.normalizeOptionalFilter(query.campus);
    const capability = this.normalizeOptionalFilter(query.capability);
    const limit = this.parseLimit(query.limit);

    let after: AcademicResourceQueryFilter['after'];
    if (query.cursor !== undefined) {
      if (typeof query.cursor !== 'string' || query.cursor.trim().length === 0) {
        throw new SyncacademiaProblemException({
          status: HttpStatus.BAD_REQUEST,
          code: ErrorCode.BAD_REQUEST,
          detail: SyncacademiaErrorDetail.INVALID_RESOURCE_CURSOR,
        });
      }

      const decoded = decodeAcademicResourceCursor(query.cursor, {
        kind,
        campus,
        capability,
      });
      if (!decoded) {
        throw new SyncacademiaProblemException({
          status: HttpStatus.BAD_REQUEST,
          code: ErrorCode.BAD_REQUEST,
          detail: SyncacademiaErrorDetail.INVALID_RESOURCE_CURSOR,
        });
      }
      after = decoded;
    }

    return {
      ...(kind !== undefined ? { kind } : {}),
      ...(campus !== undefined ? { campus } : {}),
      ...(capability !== undefined ? { capability } : {}),
      limit,
      ...(after !== undefined ? { after } : {}),
    };
  }

  private normalizeOptionalFilter(raw: unknown): string | undefined {
    if (raw === undefined) {
      return undefined;
    }
    if (typeof raw !== 'string') {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: SyncacademiaErrorDetail.INVALID_RESOURCE_QUERY,
      });
    }
    const trimmed = raw.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > ResourceCatalogDefaults.MAX_FILTER_LENGTH ||
      hasControlCharacter(trimmed) ||
      UNSAFE_DOCUMENT_SCHEME_PATTERN.test(trimmed)
    ) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: SyncacademiaErrorDetail.INVALID_RESOURCE_QUERY,
      });
    }
    return trimmed;
  }

  private parseLimit(raw: string | number | undefined): number {
    if (raw === undefined) {
      return ResourceCatalogDefaults.DEFAULT_LIMIT;
    }

    let parsed: number;
    if (typeof raw === 'number') {
      parsed = raw;
    } else if (
      typeof raw === 'string' &&
      POSITIVE_INTEGER_PATTERN.test(raw.trim())
    ) {
      parsed = Number.parseInt(raw.trim(), 10);
    } else {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: SyncacademiaErrorDetail.INVALID_RESOURCE_QUERY,
      });
    }

    if (
      !Number.isInteger(parsed) ||
      parsed < ResourceCatalogDefaults.MIN_LIMIT ||
      parsed > ResourceCatalogDefaults.MAX_LIMIT
    ) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: SyncacademiaErrorDetail.INVALID_RESOURCE_QUERY,
      });
    }

    return parsed;
  }
}
