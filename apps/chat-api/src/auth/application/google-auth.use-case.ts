import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../common/constants/app.constants.js';
import type { ConversationsRepositoryPort } from '../../conversations/application/conversations.repository.port.js';
import { CONVERSATIONS_REPOSITORY } from '../../conversations/conversations.constants.js';
import {
  AuthErrorBody,
  ERROR_MESSAGES,
  ErrorCode,
  GOOGLE_IDENTITY_PROVIDER,
  OAUTH_RANDOM_BYTES_LENGTH,
} from '../auth.constants.js';
import { timingSafeStringsEqual, validateGoogleClaims } from '../domain/google-claims.validator.js';
import type { GoogleIdentityProviderPort } from './google-identity-provider.port.js';

/** Data returned when initiating a Google OAuth login redirect. */
export interface StartGoogleLoginResult {
  authorizationUrl: string;
  state: string;
  nonce: string;
}

/** Inputs extracted from the Google OAuth callback request. */
export interface HandleGoogleCallbackInput {
  code?: string;
  state?: string;
  error?: string;
  cookieState?: string;
  cookieNonce?: string;
}

/** Public user summary returned after successful Google sign-in. */
export interface GoogleAuthCallbackResponse {
  userId: string;
  email: string;
  displayName: string | null;
}

function buildErrorBody(code: ErrorCode, details?: Record<string, unknown>): AuthErrorBody {
  const body: AuthErrorBody = {
    code,
    message: ERROR_MESSAGES[code],
  };

  if (details !== undefined) {
    body.details = details;
  }

  return body;
}

/** Application use case orchestrating Google OAuth sign-in and user provisioning. */
@Injectable()
export class GoogleAuthUseCase {
  constructor(
    @Inject(GOOGLE_IDENTITY_PROVIDER)
    private readonly googleProvider: GoogleIdentityProviderPort,
    @Inject(CONVERSATIONS_REPOSITORY)
    private readonly conversationsRepository: ConversationsRepositoryPort,
    private readonly configService: ConfigService,
  ) {}

  /** Generates OAuth state/nonce values and builds the Google authorization redirect URL. */
  startLogin(): StartGoogleLoginResult {
    this.ensureConfigured();

    const state = randomBytes(OAUTH_RANDOM_BYTES_LENGTH).toString('base64url');
    const nonce = randomBytes(OAUTH_RANDOM_BYTES_LENGTH).toString('base64url');
    const allowedHd = this.getAllowedHd();
    const authorizationUrl = this.googleProvider.buildAuthorizationUrl({
      state,
      nonce,
      ...(allowedHd ? { hd: allowedHd } : {}),
    });

    return { authorizationUrl, state, nonce };
  }

  /** Verifies the OAuth callback, validates Google claims, and provisions the AURA user. */
  async handleCallback(input: HandleGoogleCallbackInput): Promise<GoogleAuthCallbackResponse> {
    this.ensureConfigured();
    this.validateCallbackParams(input);

    const claims = await this.googleProvider.exchangeCodeAndVerifyIdToken(input.code ?? '');
    const validation = validateGoogleClaims(claims, input.cookieNonce ?? '', this.getAllowedHd());

    if (!validation.ok) {
      throw new HttpException(
        buildErrorBody(validation.code, validation.details),
        validation.httpStatus,
      );
    }

    const user = await this.conversationsRepository.getOrCreateUserByGoogleSub({
      googleSub: validation.identity.googleSub,
      email: validation.identity.email,
      displayName: validation.identity.displayName,
    });

    return {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
    };
  }

  private ensureConfigured(): void {
    if (!this.googleProvider.isConfigured()) {
      throw new ServiceUnavailableException(buildErrorBody(ErrorCode.GOOGLE_AUTH_NOT_CONFIGURED));
    }
  }

  private validateCallbackParams(input: HandleGoogleCallbackInput): void {
    if (input.error) {
      throw new BadRequestException(buildErrorBody(ErrorCode.GOOGLE_AUTH_CALLBACK_ERROR));
    }

    if (!input.code) {
      throw new BadRequestException(buildErrorBody(ErrorCode.GOOGLE_AUTH_CODE_MISSING));
    }

    const hasMatchingState =
      Boolean(input.state) &&
      Boolean(input.cookieState) &&
      timingSafeStringsEqual(input.state ?? '', input.cookieState ?? '');

    if (!hasMatchingState) {
      throw new BadRequestException(buildErrorBody(ErrorCode.GOOGLE_AUTH_STATE_MISMATCH));
    }
  }

  private getAllowedHd(): string | undefined {
    const raw = this.configService.get<string>(EnvKey.GOOGLE_ALLOWED_HD);
    const trimmed = raw?.trim();
    return trimmed ? trimmed : undefined;
  }
}
