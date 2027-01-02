import { createHmac } from 'node:crypto';
import {
  DelegatedAudience,
  DelegatedAuthDefaults,
  DelegatedAuthEnv,
  DelegatedScope,
  DelegatedUserRole,
  G1AuthMode,
} from '../../../common/auth/delegated-auth.constants.js';
import { PlatformDelegatedTokenVerifierService } from '../../../common/auth/platform-delegated-token-verifier.service.js';
import { AuthContextMode } from '../../domain/syncacademia.enums.js';
import { LocalActorContextAdapter } from './local-actor-context.adapter.js';
import { PlatformActorContextAdapter } from './platform-actor-context.adapter.js';

const SHARED_SECRET = 'aura-chat-09-platform-actor-adapter-secret-2026';
const STUDENT_ID = '550e8400-e29b-41d4-a716-446655440010';
const JTI_ID = '22222222-2222-4222-8222-222222222222';
const SYNTHETIC_LOCAL_TOKEN = 'local-student-001';

function mintJwt(audience: DelegatedAudience): string {
  const nowSec = Math.floor(
    Date.now() / DelegatedAuthDefaults.MILLISECONDS_PER_SECOND,
  );
  const header = Buffer.from(
    JSON.stringify({
      alg: DelegatedAuthDefaults.EXPECTED_ALG,
      typ: DelegatedAuthDefaults.EXPECTED_TYP,
    }),
    'utf8',
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: DelegatedAuthDefaults.ISSUER,
      sub: STUDENT_ID,
      aud: audience,
      azp: DelegatedAuthDefaults.ISSUER,
      role: DelegatedUserRole.USER,
      scope: DelegatedScope.SYNCACADEMIA_WRITE,
      iat: nowSec,
      nbf: nowSec,
      exp: nowSec + 120,
      jti: JTI_ID,
    }),
    'utf8',
  ).toString('base64url');
  const signature = createHmac(
    DelegatedAuthDefaults.HMAC_ALGORITHM,
    SHARED_SECRET,
  )
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

describe('PlatformActorContextAdapter', () => {
  const originalMode = process.env[DelegatedAuthEnv.G1_AUTH_MODE];
  const originalSecret =
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET];
  const originalIssuer =
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER];

  const adapter = new PlatformActorContextAdapter(
    new PlatformDelegatedTokenVerifierService(),
    new LocalActorContextAdapter(),
  );

  beforeEach(() => {
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] = SHARED_SECRET;
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER] =
      DelegatedAuthDefaults.ISSUER;
  });

  afterAll(() => {
    if (originalMode === undefined) {
      delete process.env[DelegatedAuthEnv.G1_AUTH_MODE];
    } else {
      process.env[DelegatedAuthEnv.G1_AUTH_MODE] = originalMode;
    }
    if (originalSecret === undefined) {
      delete process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET];
    } else {
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] =
        originalSecret;
    }
    if (originalIssuer === undefined) {
      delete process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER];
    } else {
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER] =
        originalIssuer;
    }
  });

  it('should resolve platform actor when delegated JWT has syncacademia audience in integrated mode', async () => {
    process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.INTEGRATED;
    const token = mintJwt(DelegatedAudience.SYNCACADEMIA);

    const actor = await adapter.resolveFromBearerToken(token);

    expect(actor).toEqual({
      actorId: STUDENT_ID,
      scopes: [DelegatedScope.SYNCACADEMIA_WRITE],
      serviceId: DelegatedAuthDefaults.ISSUER,
      authMode: AuthContextMode.PLATFORM_AUTH,
      correlationId: JTI_ID,
    });
  });

  it('should reject synthetic local tokens and wrong audience JWTs when in integrated mode', async () => {
    process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.INTEGRATED;
    const wrongAudToken = mintJwt(DelegatedAudience.SYNCNOTES);

    const syntheticActor = await adapter.resolveFromBearerToken(
      SYNTHETIC_LOCAL_TOKEN,
    );
    const wrongAudActor = await adapter.resolveFromBearerToken(wrongAudToken);

    expect(syntheticActor).toBeNull();
    expect(wrongAudActor).toBeNull();
  });

  it('should fall back to local double when token is synthetic and mode is local_double', async () => {
    process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.LOCAL_DOUBLE;

    const actor = await adapter.resolveFromBearerToken(SYNTHETIC_LOCAL_TOKEN);

    expect(actor?.authMode).toBe(AuthContextMode.LOCAL_DOUBLE);
    expect(actor?.actorId).toBe('fixture-student-001');
  });
});
