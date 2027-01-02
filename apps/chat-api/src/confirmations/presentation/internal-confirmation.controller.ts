import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../../auth/presentation/public.decorator.js';
import { EnvKey } from '../../common/constants/app.constants.js';
import {
  ConfirmationException,
  ConfirmationsUseCase,
  type VerifyConfirmationResult,
} from '../application/confirmations.use-case.js';
import {
  CONFIRMATION_HEX_DIGEST_PATTERN,
  CONFIRMATION_MAX_CLOCK_SKEW_MS,
  CONFIRMATION_MIN_SECRET_LENGTH,
  CONFIRMATION_PARAMETERS_VERSION_V1,
  CONFIRMATION_TIMESTAMP_PATTERN,
  ConfirmationErrorCode,
  ConfirmationRoute,
  INTERNAL_CONFIRMATION_SIGNING_CONTEXT,
  INTERNAL_CONFIRMATIONS_ROUTE_PREFIX,
  InternalConfirmationHeader,
} from '../confirmations.constants.js';
import { InternalVerifyConfirmationDto } from './dto/confirmations.dto.js';

/** Builds the canonical HMAC signing string shared with Grupo 1 verifiers. */
export function buildInternalConfirmationSigningPayload(params: {
  confirmationId: string;
  userId: string;
  operation: string;
  parametersHash: string;
  parametersVersion: string;
  idempotencyKey: string;
  timestamp: string;
}): string {
  return [
    INTERNAL_CONFIRMATION_SIGNING_CONTEXT,
    params.confirmationId,
    params.userId,
    params.operation,
    params.parametersHash.toLowerCase(),
    params.parametersVersion,
    params.idempotencyKey,
    params.timestamp,
  ].join('\n');
}

/**
 * Service-only endpoint verifying and atomically consuming approved
 * confirmations for Grupo 1 modules using domain-separated HMAC-SHA256.
 */
@ApiExcludeController()
@Controller(INTERNAL_CONFIRMATIONS_ROUTE_PREFIX)
export class InternalConfirmationController {
  constructor(
    private readonly confirmations: ConfirmationsUseCase,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post(ConfirmationRoute.INTERNAL_VERIFY)
  @HttpCode(HttpStatus.OK)
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  )
  async verify(
    @Body() dto: InternalVerifyConfirmationDto,
    @Headers(InternalConfirmationHeader.TIME) timestamp: string | undefined,
    @Headers(InternalConfirmationHeader.SIGNATURE)
    signature: string | undefined,
  ): Promise<VerifyConfirmationResult> {
    const secret = this.config.get<string>(EnvKey.AURA_DELEGATED_TOKEN_SECRET);
    if (!secret || secret.length < CONFIRMATION_MIN_SECRET_LENGTH) {
      throw new ConfirmationException(
        ConfirmationErrorCode.CONFIRMATION_SERVICE_UNAVAILABLE,
      );
    }

    const version =
      dto.parametersVersion?.trim() || CONFIRMATION_PARAMETERS_VERSION_V1;
    const idempotencyKey = dto.idempotencyKey?.trim() ?? '';
    const time = Number(timestamp);
    const payload = buildInternalConfirmationSigningPayload({
      confirmationId: dto.confirmationId,
      userId: dto.userId,
      operation: dto.operation,
      parametersHash: dto.parametersHash,
      parametersVersion: version,
      idempotencyKey,
      timestamp: timestamp ?? '',
    });
    const expected = createHmac('sha256', secret).update(payload).digest();
    const provided =
      typeof signature === 'string' &&
      CONFIRMATION_HEX_DIGEST_PATTERN.test(signature)
        ? Buffer.from(signature, 'hex')
        : Buffer.alloc(0);

    const isInvalidCredential =
      !timestamp ||
      !CONFIRMATION_TIMESTAMP_PATTERN.test(timestamp) ||
      !Number.isSafeInteger(time) ||
      Math.abs(Date.now() - time) > CONFIRMATION_MAX_CLOCK_SKEW_MS ||
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected);
    if (isInvalidCredential) {
      throw new ConfirmationException(
        ConfirmationErrorCode.CONFIRMATION_INVALID_SERVICE_CREDENTIAL,
      );
    }

    return this.confirmations.verifyAndConsume({
      confirmationId: dto.confirmationId,
      userId: dto.userId,
      operation: dto.operation,
      parametersHash: dto.parametersHash,
      parametersVersion: version,
      idempotencyKey: idempotencyKey || null,
    });
  }
}
