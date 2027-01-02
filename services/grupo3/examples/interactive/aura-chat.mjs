// Disposable integration fixture. It never reads deployment credentials or signs tokens itself.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export async function openChat() {
  const root = process.env.AURA_BUILD;
  const db = process.env.CHAT_DATABASE_URL;
  assert.match(
    db,
    /^postgresql:\/\/aura_demo@localhost:5432\/aura_chat_demo\?host=\/tmp\/aura-g3\.[a-zA-Z0-9]{8}&schema=public$/,
  );
  assert.equal(
    process.env.DATABASE_URL,
    db.replace('aura_chat_demo', 'aura_g3_demo').replace('public', 'grupo3'),
  );
  assert.equal(process.env.NODE_ENV, 'test');
  const load = (path) => import(pathToFileURL(root + '/' + path + '.js').href);
  const chatModule = (path) => load('apps/chat-api/dist/' + path);
  const common = (path) => load('services/grupo1-api/dist/common/' + path);
  const { Test } = createRequire(root + '/apps/chat-api/package.json')('@nestjs/testing');
  process.env.AURA_DELEGATED_TOKEN_SECRET = randomBytes(48).toString('hex');
  process.env.G1_AUTH_MODE = 'integrated';
  const { AppModule } = await chatModule('app.module');
  const { SessionUseCase } = await chatModule('auth/application/session.use-case');
  const { DelegatedIdentityService } = await chatModule('auth/application/delegated-identity.service');
  const { PrismaService } = await chatModule('prisma/prisma.service');
  const { SESSION_COOKIE_NAME } = await chatModule('auth/auth.constants');
  const { PlatformDelegatedTokenVerifierService } = await common(
    'auth/platform-delegated-token-verifier.service',
  );
  const { ChatApiConfirmationVerifierAdapter } = await common(
    'confirmation/chat-api-confirmation-verifier.adapter',
  );
  const { computeConfirmationParametersHash } = await common('confirmation/confirmation-parameters.hash');
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const chat = module.createNestApplication({ logger: false });
  await chat.listen(0, '127.0.0.1');
  const origin = await chat.getUrl();
  process.env.CHAT_API_INTERNAL_URL = origin;
  const prisma = chat.get(PrismaService);
  const sessions = chat.get(SessionUseCase);
  const issuer = chat.get(DelegatedIdentityService);
  const verifier = new PlatformDelegatedTokenVerifierService();
  const approvals = new ChatApiConfirmationVerifierAdapter(verifier);
  const active = new Map();
  let purge;

  const platform = {
    onRevocation(callback) {
      purge = callback;
      return () => {
        purge = undefined;
      };
    },
    async verify(header, audience) {
      const token = verifier.extractBearerToken(header);
      if (!token || !verifier.isIntegratedMode()) return null;
      const result = verifier.verifyBearerToken(token, audience);
      if (!result.ok) return null;
      const { subject, serviceId, keyId, role, expiresAt, scopes } = result.identity;
      if (serviceId !== 'aura.chat-api' || keyId !== 'aura-delegated-v1' || !active.has(subject)) return null;
      try {
        const user = await sessions.resolveSessionUser(active.get(subject));
        if (user.userId !== subject || user.role !== role) return null;
        return { ownerId: subject, expiresAt: expiresAt * 1000, scopes };
      } catch {
        return null;
      }
    },
    async confirmation(id, context) {
      const { ownerId, operation, target, body, key, expiresAt } = context;
      const result = await approvals.verifyConfirmation({
        confirmationId: id,
        actorId: ownerId,
        operationId: operation,
        parametersHash: computeConfirmationParametersHash({ target, body }),
        parametersVersion: 'v1',
        idempotencyKey: key,
      });
      return result.verified && result.mode === 'platform_auth'
        ? { ownerId, operation, target, body, expiresAt }
        : null;
    },
  };

  async function student() {
    const { id } = await prisma.user.create({
      data: {
        googleSub: randomUUID(),
        email: randomUUID() + '@example.invalid',
        displayName: 'Estudiante',
      },
    });
    const { token } = await sessions.createSession(id);
    active.set(id, token);
    const cookie = SESSION_COOKIE_NAME + '=' + token;
    async function request(path, body) {
      const upload = body instanceof FormData;
      const response = await fetch(origin + path, {
        method: body ? 'POST' : 'GET',
        headers: upload ? { cookie } : { cookie, 'content-type': 'application/json' },
        body: upload ? body : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      assert.ok(response.ok, 'Chat ' + path.split('/')[1] + ' returned ' + response.status);
      return response.json();
    }
    await request('/auth/session');
    return {
      id,
      // The student owns the original. Only the temporary copy goes to G3.
      upload(file) {
        const body = new FormData();
        body.set('file', file);
        body.set('purpose', 'private_study');
        return request('/documents', body);
      },
      content(documentId) {
        return fetch(origin + '/documents/' + encodeURIComponent(documentId) + '/content', {
          headers: { cookie },
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
      },
      async authorize(scope, audience = 'g3.' + scope.split(':')[0]) {
        const user = await sessions.resolveSessionUser(token);
        return 'Bearer ' + issuer.issueForUser(user, { audience, scopes: [scope] }).token;
      },
      async prepare({ operation, target = '', body }) {
        const approval = await request('/confirmations', { operation, parameters: { target, body } });
        assert.equal(approval.parametersHash, computeConfirmationParametersHash({ target, body }));
        return approval.confirmationId;
      },
      decide: (id, choice) => request('/confirmations/' + id + '/' + choice, {}),
      endSession: () => sessions.revokeSession(token),
      async deliverRevocation() {
        // Delivery of the revocation event is simulated, session invalidation is real.
        await purge(id);
        active.delete(id);
      },
    };
  }
  return { platform, student, count: () => prisma.confirmation.count(), close: () => chat.close() };
}
