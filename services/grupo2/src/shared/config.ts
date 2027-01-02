import { isAbsolute } from 'node:path';
import type { TokenSettings } from './identity.js';

const MODES = ['local', 'integrated'] as const;

export type Mode = (typeof MODES)[number];

export interface AppConfig {
  mode: Mode;
  host: string;
  port: number;
  databaseUrl: string | undefined;
  weeklyRound?: string;
  optimizerPython?: string;
  token: TokenSettings;
  /** Undefined until someone turns on the real reference lookups. */
  lookups?: LookupSettings;
}

export interface LookupSettings {
  mailto: string | undefined;
  openAlexKey: string | undefined;
  grobidUrl: string | undefined;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

// Public on purpose: it only signs identities for a process bound to this machine.
export const LOCAL_TOKEN: TokenSettings = { secret: 'grupo2-local-double-not-a-secret-key', issuer: 'grupo2.local' };

const MIN_SECRET_BYTES = 32;

const isMode = (value: string): value is Mode => MODES.some((mode) => mode === value);

const isPostgresUrl = (value: string) => /^postgres(ql)?:\/\//.test(value) && URL.canParse(value);

// Problems name the variable and never its value, because values can hold secrets.
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const read = (name: string) => env[name]?.trim() || undefined;
  const problems: string[] = [];

  const mode = read('GRUPO2_MODE') ?? 'integrated';
  const port = read('PORT') ?? '3002';
  const host = read('HOST') ?? '127.0.0.1';
  const databaseUrl = read('DATABASE_URL');
  const weeklyRound = read('GRUPO2_WEEKLY_ROUND');
  const optimizerPython = read('GRUPO2_ORTOOLS_PYTHON');
  const secret = read('AURA_DELEGATED_TOKEN_SECRET');
  const issuer = read('AURA_DELEGATED_TOKEN_ISSUER') ?? 'aura.chat-api';

  const providers = read('REFCHECK_PROVIDERS') ?? 'off';
  const mailto = read('CROSSREF_MAILTO');
  const openAlexKey = read('OPENALEX_API_KEY');
  const grobidUrl = read('GROBID_URL');

  if (providers !== 'off' && providers !== 'public') problems.push('REFCHECK_PROVIDERS must be one of: off, public');
  if (mailto !== undefined && !/^[^\s@]+@[^\s@]+$/.test(mailto)) problems.push('CROSSREF_MAILTO must be an email address');
  // The path is added to this address, so a missing final slash would drop its last part.
  if (grobidUrl !== undefined && !(/^https?:\/\/.*\/$/.test(grobidUrl) && URL.canParse(grobidUrl))) problems.push('GROBID_URL must be an HTTP URL ending in /');
  if (!isMode(mode)) problems.push(`GRUPO2_MODE must be one of: ${MODES.join(', ')}`);
  if (optimizerPython && !isAbsolute(optimizerPython)) problems.push('GRUPO2_ORTOOLS_PYTHON must be an absolute path');
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) problems.push('PORT must be an integer from 1 to 65535');
  if (mode === 'local' && !['127.0.0.1', '::1', 'localhost'].includes(host)) problems.push('HOST must be a loopback address when GRUPO2_MODE=local');
  if (databaseUrl === undefined && mode !== 'local') problems.push('DATABASE_URL is required unless GRUPO2_MODE=local');
  if (databaseUrl !== undefined && !isPostgresUrl(databaseUrl)) problems.push('DATABASE_URL must be a PostgreSQL URL');

  if (mode !== 'local' && Buffer.byteLength(secret ?? '') < MIN_SECRET_BYTES) {
    problems.push(`AURA_DELEGATED_TOKEN_SECRET is required unless GRUPO2_MODE=local, with at least ${MIN_SECRET_BYTES} bytes`);
  }
  if (secret === LOCAL_TOKEN.secret) problems.push('AURA_DELEGATED_TOKEN_SECRET must not be the public local key');

  if (problems.length > 0 || !isMode(mode)) throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  const token = mode === 'local' || secret === undefined ? LOCAL_TOKEN : { secret, issuer };
  const lookups = providers === 'public' ? { mailto, openAlexKey, grobidUrl } : undefined;
  return { mode, host, port: Number(port), databaseUrl, token, lookups, weeklyRound, optimizerPython };
}
