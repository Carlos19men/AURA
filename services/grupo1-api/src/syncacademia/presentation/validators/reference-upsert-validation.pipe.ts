import {
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import {
  AcademicReferenceValidationMessage,
} from '../../academic-reference.constants.js';
import { ReferenceKind } from '../../domain/syncacademia.enums.js';
import {
  UpsertAcademicDateReferenceDto,
  UpsertEvaluationReferenceDto,
  type UpsertReferenceRequestDto,
} from '../dto/academic-reference.dto.js';
import { UpsertResourceReferenceDto } from '../dto/resource-catalog.dto.js';

function collectMessages(errors: ValidationError[], prefix = ''): string[] {
  const messages: string[] = [];
  for (const error of errors) {
    const path = prefix ? `${prefix}.${error.property}` : error.property;
    if (error.constraints) {
      for (const message of Object.values(error.constraints)) {
        messages.push(`${path}: ${message}`);
      }
    }
    if (error.children && error.children.length > 0) {
      messages.push(...collectMessages(error.children, path));
    }
  }
  return messages;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Strict polymorphic validation pipe matching the OpenAPI `ReferenceUpsert`
 * `oneOf` union (`resource`, `evaluation`, `academic_date`).
 */
@Injectable()
export class ReferenceUpsertValidationPipe
  implements PipeTransform<unknown, Promise<UpsertReferenceRequestDto>>
{
  async transform(value: unknown): Promise<UpsertReferenceRequestDto> {
    if (!isPlainObject(value)) {
      throw new BadRequestException(['Request body must be a JSON object.']);
    }

    const dtoClass = this.resolveDtoClass(value.kind);
    if (!dtoClass) {
      throw new BadRequestException([
        AcademicReferenceValidationMessage.UNKNOWN_KIND,
      ]);
    }

    const instance = plainToInstance(
      dtoClass as new () => UpsertReferenceRequestDto,
      value,
      { enableImplicitConversion: false },
    );
    const errors = await validate(instance, {
      whitelist: true,
      forbidNonWhitelisted: true,
      stopAtFirstError: false,
    });
    const messages = collectMessages(errors);

    if (
      value.kind === ReferenceKind.EVALUATION &&
      isPlainObject(value.record) &&
      !Object.prototype.hasOwnProperty.call(value.record, 'weightPercent')
    ) {
      messages.push('record.weightPercent: weightPercent is required (number or null).');
    }

    if (messages.length > 0) {
      throw new BadRequestException(messages);
    }

    return instance;
  }

  private resolveDtoClass(kind: unknown) {
    if (kind === ReferenceKind.RESOURCE) {
      return UpsertResourceReferenceDto;
    }
    if (kind === ReferenceKind.EVALUATION) {
      return UpsertEvaluationReferenceDto;
    }
    if (kind === ReferenceKind.ACADEMIC_DATE) {
      return UpsertAcademicDateReferenceDto;
    }
    return null;
  }
}
