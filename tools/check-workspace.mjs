import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const required = [
  'apps/chat-web',
  'apps/chat-api',
  'services/grupo1-api',
  'services/grupo2',
  'services/grupo3',
  'services/grupo4',
  'packages',
  'contracts',
  'infra/docker',
  'docs',
];
const missing = required.filter((path) => !existsSync(join(root, path)));
const workspacePatterns = manifest.workspaces ?? [];
const workspaceDirs = workspacePatterns.flatMap((pattern) => {
  const parent = pattern.split('/')[0];
  if (!existsSync(join(root, parent))) return [];
  return readdirSync(join(root, parent), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${parent}/${entry.name}`)
    .filter((path) => existsSync(join(root, path, 'package.json')));
});

if (missing.length) {
  console.error(`Faltan directorios requeridos: ${missing.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log(`Estructura base correcta. Workspaces npm detectados: ${workspaceDirs.length}.`);
}
