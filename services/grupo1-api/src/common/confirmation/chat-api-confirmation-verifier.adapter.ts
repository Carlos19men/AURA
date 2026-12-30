import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PlatformDelegatedTokenVerifierService } from '../auth/platform-delegated-token-verifier.service.js';
import {
  CONFIRMATION_MIN_SECRET_LENGTH,
  CONFIRMATION_PARAMETERS_VERSION_V1,
  CONFIRMATION_UUID_PATTERN,
  CONFIRMATION_VERIFY_MODE_PLATFORM,
  ConfirmationEnv,
  ConfirmationRejectionReason,
  ConfirmationVerifyTimeout,
  INTERNAL_CONFIRMATION_SIGNING_CONTEXT,
  INTERNAL_CONFIRMATION_VERIFY_PATH,
  InternalConfirmationHeader,
} from './confirmation.constants.js';
import type {
  ConfirmationVerificationResult,
  ConfirmationVerifierPort,
  VerifyConfirmationParams,
} from './confirmation-verifier.port.js';

/** Builds the canonical HMAC signing string matching `chat-api`. */
export function buildConfirmationVerifySigningPayload(params: {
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

function resolveVerifyTimeoutMs(): number {
  const raw = Number(
    process.env[ConfirmationEnv.G1_CONFIRMATION_VERIFY_TIMEOUT_MS],
  );
  const isValid =
    Number.isInteger(raw) &&
    raw >= ConfirmationVerifyTimeout.MIN_MS &&
    raw <= ConfirmationVerifyTimeout.MAX_MS;
  return isValid ? raw : ConfirmationVerifyTimeout.DEFAULT_MS;
}

function reject(
  reason: string,
  message?: string,
): ConfirmationVerificationResult {
  return {
    verified: false,
    mode: CONFIRMATION_VERIFY_MODE_PLATFORM,
    reason,
    ...(message ? { message } : {}),
  };
}

/**
 * Reusable HMAC-signed HTTP adapter verifying single-use confirmations against
 * `chat-api` for Grupo 1 privileged writes (SyncNotes retirement and SA-09).
 * Always fails closed on missing config, invalid signatures, 5xx, or timeouts.
 */
@Injectable()
export class ChatApiConfirmationVerifierAdapter
  implements ConfirmationVerifierPort
{
  constructor(
    private readonly tokenVerifier: PlatformDelegatedTokenVerifierService,
  ) {}

  async verifyConfirmation(
    params: VerifyConfirmationParams,
  ): Promise<ConfirmationVerificationResult> {
    const confirmationId = params.confirmationId.trim();
    const userId = params.actorId.trim();
    const parametersHash = (params.parametersHash ?? '').trim().toLowerCase();
    const parametersVersion =
      params.parametersVersion?.trim() || CONFIRMATION_PARAMETERS_VERSION_V1;
    const idempotencyKey = params.idempotencyKey?.trim() ?? '';

    const hasValidIds =
      CONFIRMATION_UUID_PATTERN.test(confirmationId) &&
      CONFIRMATION_UUID_PATTERN.test(userId) &&
      /^[0-9a-f]{64}$/i.test(parametersHash);
    if (!hasValidIds) {
      return reject(
        this.tokenVerifier.isIntegratedMode()
          ? ConfirmationRejectionReason.CONFIRMATION_NOT_FOUND
          : ConfirmationRejectionReason.CONFIRMATION_INVALID_FORMAT,
      );
    }

    const secret =
      process.env[ConfirmationEnv.AURA_DELEGATED_TOKEN_SECRET] ?? '';
    const baseUrl = (
      process.env[ConfirmationEnv.CHAT_API_INTERNAL_URL] ?? ''
    )
      .trim()
      .replace(/\/+$/, '');
    if (
      secret.length < CONFIRMATION_MIN_SECRET_LENGTH ||
      baseUrl.length === 0
    ) {
      return reject(ConfirmationRejectionReason.CONFIRMATION_SERVICE_UNAVAILABLE);
    }

    const timestamp = String(Date.now());
    const payload = buildConfirmationVerifySigningPayload({
      confirmationId,
      userId,
      operation: params.operationId,
      parametersHash,
      parametersVersion,
      idempotencyKey,
      timestamp,
    });
    const signature = createHmac('sha256', secret)
      .update(payload)
      .digest('hex');

    const url = `${baseUrl}${INTERNAL_CONFIRMATION_VERIFY_PATH}`;
    const timeoutMs = resolveVerifyTimeoutMs();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [InternalConfirmationHeader.TIME]: timestamp,
          [InternalConfirmationHeader.SIGNATURE]: signature,
        },
        body: JSON.stringify({
          confirmationId,
          userId,
          operation: params.operationId,
          parametersHash,
          parametersVersion,
          ...(idempotencyKey ? { idempotencyKey } : {}),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return reject(
          ConfirmationRejectionReason.CONFIRMATION_SERVICE_UNAVAILABLE,
        );
      }

      const body = (await response.json()) as Record<string, unknown>;
      if (body.verified === true) {
        return {
          verified: true,
          mode: CONFIRMATION_VERIFY_MODE_PLATFORM,
          replayed: body.replayed === true,
        };
      }

      const reason =
        typeof body.reason === 'string' && body.reason.trim().length > 0
          ? body.reason.trim()
          : ConfirmationRejectionReason.CONFIRMATION_NOT_FOUND;
      const message =
        typeof body.message === 'string' ? body.message : undefined;
      return reject(reason, message);
    } catch {
      return reject(
        ConfirmationRejectionReason.CONFIRMATION_SERVICE_UNAVAILABLE,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
