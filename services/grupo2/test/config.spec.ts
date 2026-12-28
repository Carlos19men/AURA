import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/shared/config.js';

const DATABASE_URL = 'postgresql://user:secret-value@localhost:5432/grupo2';

describe('loadConfig', () => {
  it('starts in local mode without external settings', () => {
    expect(loadConfig({ GRUPO2_MODE: 'local' })).toEqual({ mode: 'local', host: '127.0.0.1', port: 3002, databaseUrl: undefined });
  });

  it('accepts a complete integrated configuration', () => {
    expect(loadConfig({ GRUPO2_MODE: 'integrated', HOST: '0.0.0.0', PORT: '8080', DATABASE_URL })).toEqual({
      mode: 'integrated',
      host: '0.0.0.0',
      port: 8080,
      databaseUrl: DATABASE_URL,
    });
  });

  it('treats an unset mode as integrated, so a deployment never falls back to local doubles', () => {
    expect(loadConfig({ DATABASE_URL }).mode).toBe('integrated');
  });

  it.each([undefined, '', '  '])('rejects integrated mode when DATABASE_URL is %j', (value) => {
    expect(() => loadConfig({ GRUPO2_MODE: 'integrated', DATABASE_URL: value })).toThrow('DATABASE_URL');
  });

  it.each(['0', '65536', '3002.5', 'abc', '1e3'])('rejects PORT=%s', (PORT) => {
    expect(() => loadConfig({ GRUPO2_MODE: 'local', PORT })).toThrow('PORT');
  });

  it('reports every problem at once without printing values', () => {
    const load = () => loadConfig({ GRUPO2_MODE: 'secret-mode', PORT: 'secret-port', DATABASE_URL: 'secret-value' });
    expect(load).toThrow(/GRUPO2_MODE.*PORT.*DATABASE_URL/s);
    expect(load).not.toThrow(/secret-/);
  });
});
