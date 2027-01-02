import { describe, expect, it } from 'vitest';
import { LOCAL_TOKEN, loadConfig } from '../src/shared/config.js';

const DATABASE_URL = 'postgresql://user:secret-value@localhost:5432/grupo2';
const AURA_DELEGATED_TOKEN_SECRET = 'synthetic-secret-value-for-tests-01';
const integrated = { GRUPO2_MODE: 'integrated', DATABASE_URL, AURA_DELEGATED_TOKEN_SECRET };

describe('loadConfig', () => {
  it('starts in local mode without external settings', () => {
    expect(loadConfig({ GRUPO2_MODE: 'local' })).toEqual({ mode: 'local', host: '127.0.0.1', port: 3002, databaseUrl: undefined, token: LOCAL_TOKEN });
  });

  it('accepts a complete integrated configuration', () => {
    expect(loadConfig({ ...integrated, HOST: '0.0.0.0', PORT: '8080' })).toEqual({
      mode: 'integrated',
      host: '0.0.0.0',
      port: 8080,
      databaseUrl: DATABASE_URL,
      token: { secret: AURA_DELEGATED_TOKEN_SECRET, issuer: 'aura.chat-api' },
    });
  });

  it('treats an unset mode as integrated, so a deployment never falls back to local doubles', () => {
    expect(loadConfig({ DATABASE_URL, AURA_DELEGATED_TOKEN_SECRET }).mode).toBe('integrated');
  });

  it.each([undefined, '', '  '])('rejects integrated mode when DATABASE_URL is %j', (value) => {
    expect(() => loadConfig({ ...integrated, DATABASE_URL: value })).toThrow('DATABASE_URL');
  });

  it.each([undefined, 'short-secret-value', LOCAL_TOKEN.secret])('rejects integrated mode with the signing key %j', (value) => {
    expect(() => loadConfig({ ...integrated, AURA_DELEGATED_TOKEN_SECRET: value })).toThrow('AURA_DELEGATED_TOKEN_SECRET');
  });

  it('ignores a configured key in local mode and refuses to expose local mode to the network', () => {
    expect(loadConfig({ ...integrated, GRUPO2_MODE: 'local' }).token).toBe(LOCAL_TOKEN);
    expect(() => loadConfig({ GRUPO2_MODE: 'local', HOST: '0.0.0.0' })).toThrow('HOST');
  });

  it.each(['0', '65536', '3002.5', 'abc', '1e3'])('rejects PORT=%s', (PORT) => {
    expect(() => loadConfig({ GRUPO2_MODE: 'local', PORT })).toThrow('PORT');
  });

  it('keeps the real reference lookups off until someone asks for them', () => {
    const settings = { CROSSREF_MAILTO: 'equipo@example.org', OPENALEX_API_KEY: 'key', GROBID_URL: 'http://grobid.test/' };
    expect(loadConfig({ ...integrated, ...settings }).lookups).toBeUndefined();
    expect(loadConfig({ ...integrated, ...settings, REFCHECK_PROVIDERS: 'public' }).lookups)
      .toEqual({ mailto: 'equipo@example.org', openAlexKey: 'key', grobidUrl: 'http://grobid.test/' });
  });

  it.each([['REFCHECK_PROVIDERS', 'yes'], ['CROSSREF_MAILTO', 'equipo'], ['GROBID_URL', 'grobid.test/'], ['GROBID_URL', 'http://grobid.test/v1']])(
    'rejects %s=%s', (name, value) => {
      expect(() => loadConfig({ ...integrated, [name]: value })).toThrow(name);
    });

  it('reports every problem at once without printing values', () => {
    const load = () => loadConfig({ GRUPO2_MODE: 'secret-mode', PORT: 'secret-port', DATABASE_URL: 'secret-value' });
    expect(load).toThrow(/GRUPO2_MODE.*PORT.*DATABASE_URL/s);
    expect(load).not.toThrow(/secret-/);
  });
});
