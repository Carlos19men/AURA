import { PlatformDelegatedTokenVerifierService } from '../../../common/auth/platform-delegated-token-verifier.service.js';
import { G1AuthMode } from '../../../common/auth/delegated-auth.constants.js';
import { ResourceCatalogOperationId } from '../../resource-catalog.constants.js';
import { LocalConfirmationVerifierAdapter } from './local-confirmation-verifier.adapter.js';

describe('LocalConfirmationVerifierAdapter', () => {
  const adapter = new LocalConfirmationVerifierAdapter(
    new PlatformDelegatedTokenVerifierService(),
  );
  const params = {
    confirmationId: 'conf-sa13-001',
    actorId: 'fixture-admin-001',
    operationId: ResourceCatalogOperationId.UPSERT_REFERENCE,
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should accept a well-formed confirmation when running with the local double', async () => {
    vi.stubEnv('G1_AUTH_MODE', G1AuthMode.LOCAL_DOUBLE);

    const result = await adapter.verifyConfirmation(params);

    expect(result.verified).toBe(true);
  });

  it('should reject every confirmation when running in integrated mode', async () => {
    vi.stubEnv('G1_AUTH_MODE', G1AuthMode.INTEGRATED);

    const result = await adapter.verifyConfirmation(params);

    expect(result.verified).toBe(false);
  });
});
