const MODES = ['local', 'integrated'] as const;

export type Mode = (typeof MODES)[number];

export interface AppConfig {
  mode: Mode;
  host: string;
  port: number;
  databaseUrl: string | undefined;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

const isMode = (value: string): value is Mode => MODES.some((mode) => mode === value);

const isPostgresUrl = (value: string) => /^postgres(ql)?:\/\//.test(value) && URL.canParse(value);

// Problems name the variable and never its value, because values can hold secrets.
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const read = (name: string) => env[name]?.trim() || undefined;
  const problems: string[] = [];

  const mode = read('GRUPO2_MODE') ?? 'integrated';
  const port = read('PORT') ?? '3002';
  const databaseUrl = read('DATABASE_URL');

  if (!isMode(mode)) problems.push(`GRUPO2_MODE must be one of: ${MODES.join(', ')}`);
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) problems.push('PORT must be an integer from 1 to 65535');
  if (databaseUrl === undefined && mode !== 'local') problems.push('DATABASE_URL is required unless GRUPO2_MODE=local');
  if (databaseUrl !== undefined && !isPostgresUrl(databaseUrl)) problems.push('DATABASE_URL must be a PostgreSQL URL');

  if (problems.length > 0 || !isMode(mode)) throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  return { mode, host: read('HOST') ?? '127.0.0.1', port: Number(port), databaseUrl };
}
