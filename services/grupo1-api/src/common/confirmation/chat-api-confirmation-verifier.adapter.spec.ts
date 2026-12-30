import { createHmac } from 'node:crypto';
import { PlatformDelegatedTokenVerifierService } from '../auth/platform-delegated-token-verifier.service.js';
import {
  buildConfirmationVerifySigningPayload,
  ChatApiConfirmationVerifierAdapter,
} from './chat-api-confirmation-verifier.adapter.js';
import {
  ConfirmationEnv,
  ConfirmationRejectionReason,
  InternalConfirmationHeader,
} from './confirmation.constants.js';
import { computeConfirmationParametersHash } from './confirmation-parameters.hash.js';

const SECRET = 'chat-18-g1-shared-hmac-secret-at-least-32-chars!!';
const CONF_ID = '00000000-0000-4000-8000-000000000101';
const USER_ID = '00000000-0000-4000-8000-000000000202';
const HASH = computeConfirmationParametersHash(
  { materialId: 'mat-1', expectedVersion: 2 },
  'v1',
);

describe('ChatApiConfirmationVerifierAdapter', () => {
  const adapter = new ChatApiConfirmationVerifierAdapter(
    new PlatformDelegatedTokenVerifierService(),
  );

  beforeEach(() => {
    vi.stubEnv('G1_AUTH_MODE', 'integrated');
    vi.stubEnv(ConfirmationEnv.AURA_DELEGATED_TOKEN_SECRET, SECRET);
    vi.stubEnv(ConfirmationEnv.CHAT_API_INTERNAL_URL, 'http://chat-api.local:3001');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('should send HMAC-signed verify request and return verified true', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ verified: true, replayed: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await adapter.verifyConfirmation({
      confirmationId: CONF_ID,
      actorId: USER_ID,
      operationId: 'syncnotes_retirar_material',
      parametersHash: HASH,
      parametersVersion: 'v1',
      idempotencyKey: 'idem-1',
    });

    expect(result).toEqual({
      verified: true,
      mode: 'platform_auth',
      replayed: false,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('http://chat-api.local:3001/internal/confirmations/verify');
    const headers = init?.headers as Record<string, string>;
    const timestamp = headers[InternalConfirmationHeader.TIME]!;
    const expectedSig = createHmac('sha256', SECRET)
      .update(
        buildConfirmationVerifySigningPayload({
          confirmationId: CONF_ID,
          userId: USER_ID,
          operation: 'syncnotes_retirar_material',
          parametersHash: HASH,
          parametersVersion: 'v1',
          idempotencyKey: 'idem-1',
          timestamp,
        }),
      )
      .digest('hex');
    expect(headers[InternalConfirmationHeader.SIGNATURE]).toBe(expectedSig);
  });

  it('should fail closed on 401, 5xx, network error, or missing secret', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Unauthorized', { status: 401 }),
    );
    const unauthorized = await adapter.verifyConfirmation({
      confirmationId: CONF_ID,
      actorId: USER_ID,
      operationId: 'syncnotes_retirar_material',
      parametersHash: HASH,
    });
    expect(unauthorized).toMatchObject({
      verified: false,
      reason: ConfirmationRejectionReason.CONFIRMATION_SERVICE_UNAVAILABLE,
    });

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('timeout'));
    const failed = await adapter.verifyConfirmation({
      confirmationId: CONF_ID,
      actorId: USER_ID,
      operationId: 'syncnotes_retirar_material',
      parametersHash: HASH,
    });
    expect(failed).toMatchObject({
      verified: false,
      reason: ConfirmationRejectionReason.CONFIRMATION_SERVICE_UNAVAILABLE,
    });

    vi.stubEnv(ConfirmationEnv.AURA_DELEGATED_TOKEN_SECRET, 'too-short');
    const noSecret = await adapter.verifyConfirmation({
      confirmationId: CONF_ID,
      actorId: USER_ID,
      operationId: 'syncnotes_retirar_material',
      parametersHash: HASH,
    });
    expect(noSecret).toMatchObject({
      verified: false,
      reason: ConfirmationRejectionReason.CONFIRMATION_SERVICE_UNAVAILABLE,
    });
  });

  it('should reject non-UUID confirmation codes in integrated mode without calling fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const result = await adapter.verifyConfirmation({
      confirmationId: 'conf-inventado-123',
      actorId: USER_ID,
      operationId: 'syncnotes_retirar_material',
      parametersHash: HASH,
    });

    expect(result).toMatchObject({
      verified: false,
      reason: ConfirmationRejectionReason.CONFIRMATION_NOT_FOUND,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
