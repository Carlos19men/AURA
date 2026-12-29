import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signToken, startApp, tokenFor } from '../http/harness.js';

const START = 'refcheck_iniciar_auditoria';
const secret = 'synthetic-integrated-test-key-0001';
const unreachable = 'postgresql://user:pass@127.0.0.1:1/example?connect_timeout=1';

describe('starting an audit fails closed', () => {
  it.each([
    ['a document outside the selected grant', { GRUPO2_MODE: 'local' }, { kind: 'google_docs', connectionId: 'connection-01', externalDocumentId: 'document-01' }],
    ['no database', { GRUPO2_MODE: 'local' }, { kind: 'pasted_references', text: 'Autor, A. (2020). Obra.' }],
    ['no real analyzer in integrated mode', { GRUPO2_MODE: 'integrated', DATABASE_URL: unreachable, AURA_DELEGATED_TOKEN_SECRET: secret }, { kind: 'pasted_references', text: 'Autor, A. (2020). Obra.' }],
  ])('with %s', async (_, env, source) => {
    const app = await startApp({ env, doubles: false });
    try {
      const token = env.GRUPO2_MODE === 'local' ? tokenFor(START) : signToken({ aud: 'g2.refcheck', scope: 'refcheck:write', iss: 'aura.chat-api', azp: 'aura.chat-api' }, { secret });
      const reply = await app.call(START, { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() }, { body: { label: null, styleHint: 'auto', source } });
      const expected = source.kind === 'google_docs' ? [403, 'EXTERNAL_AUTHORIZATION_REQUIRED'] : [503, 'DEPENDENCY_UNAVAILABLE'];
      expect([reply.status, reply.body.code]).toEqual(expected);
    } finally {
      await app.close();
    }
  });
});
