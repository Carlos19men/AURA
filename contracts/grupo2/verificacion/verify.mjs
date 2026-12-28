import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Validator } from '@seriousme/openapi-schema-validator';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));

export const SERVICES = [
  { id: 'g2.boomerang', openapi: 'boomerang.openapi.json', sheet: 'BOOMERANG.md', prefix: '/api/v1/boomerang' },
  { id: 'g2.refcheck', openapi: 'refcheck.openapi.json', sheet: 'REFCHECK.md', prefix: '/api/v1/refcheck' },
];
export const ASYNCAPI = 'grupo2.asyncapi.json';
const SUMMARY = 'RESPUESTA_CONTRATO_GRUPO_2.md';
const PACKAGE_FILES = [...SERVICES.flatMap((s) => [s.sheet, s.openapi]), ASYNCAPI, SUMMARY];

// Acceptance figures for API-01. Total examples come from section 6 of the summary.
const EXPECTED = {
  'operations g2.boomerang': 19,
  'operations g2.refcheck': 16,
  'agent candidates': 26,
  'explicit confirmations': 13,
  'idempotency keys': 14,
  channels: 4,
  'reserved channels': 1,
  'HTTP examples': 219,
  'message examples': 6,
};

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

const escapePointer = (token) => String(token).replaceAll('~', '~0').replaceAll('/', '~1');
const unescapePointer = (token) => decodeURIComponent(token).replaceAll('~1', '/').replaceAll('~0', '~');
const toPointer = (path) => path.map((token) => `/${escapePointer(token)}`).join('');

function resolvePointer(document, ref) {
  return ref
    .slice(2)
    .split('/')
    .map(unescapePointer)
    .reduce((node, key) => (node !== null && typeof node === 'object' && Object.hasOwn(node, key) ? node[key] : undefined), document);
}

function* walk(node, path = []) {
  if (node === null || typeof node !== 'object') return;
  yield [node, path];
  for (const [key, value] of Object.entries(node)) yield* walk(value, [...path, key]);
}

function operationsOf(document) {
  return Object.entries(document.paths ?? {}).flatMap(([route, item]) =>
    METHODS.filter((method) => item[method]).map((method) => ({
      route,
      method: method.toUpperCase(),
      id: item[method].operationId ?? `${method.toUpperCase()} ${route}`,
      spec: item[method],
      path: ['paths', route, method],
      parameters: [...(item.parameters ?? []), ...(item[method].parameters ?? [])].map((parameter) =>
        parameter.$ref?.startsWith('#/') ? (resolvePointer(document, parameter.$ref) ?? {}) : parameter,
      ),
    })),
  );
}

function checkReferences(document, operations, report) {
  let count = 0;
  for (const [node, path] of walk(document)) {
    if (typeof node.$ref !== 'string') continue;
    count += 1;
    if (node.$ref.startsWith('#/') && resolvePointer(document, node.$ref) !== undefined) continue;
    const owner = operations.find((operation) => operation.path.every((token, index) => path[index] === token));
    report(owner?.id ?? null, 'unresolved-ref', `${node.$ref} en #${toPointer(path)}`);
  }
  return count;
}

const examplesOf = (media) => [
  ...(media.example === undefined ? [] : [['example', media.example]]),
  ...Object.entries(media.examples ?? {}).map(([name, example]) => [name, example.value]),
];

function createSchemaChecker(AjvClass, document) {
  const ajv = new AjvClass({ strict: false, allErrors: true, validateFormats: true });
  addFormats(ajv);
  ajv.addSchema(document, 'contract.json', undefined, false);
  return (path, value) => {
    const pointer = path.map((token) => `/${encodeURIComponent(escapePointer(token))}`).join('');
    try {
      const validate = ajv.compile({ $ref: `contract.json#${pointer}` });
      return validate(value) ? null : ajv.errorsText(validate.errors);
    } catch (error) {
      return `esquema no compilable: ${error.message}`;
    }
  };
}

function checkOperation(operation, service, report) {
  const { spec, id, method, route, parameters } = operation;
  const fail = (rule, message) => report(id, rule, message);
  const requiresHeader = (name) =>
    parameters.some((p) => p.in === 'header' && p.name.toLowerCase() === name.toLowerCase() && p.required === true);
  const isQuery = spec['x-effect'] === 'query';
  const isExplicit = spec['x-confirmation-policy'] === 'explicit';

  if (!route.startsWith(`${service.prefix}/`)) fail('prefix', `${route} no empieza por ${service.prefix}/`);

  const inRoute = [...route.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]).sort().join();
  const declared = parameters.filter((p) => p.in === 'path' && p.required === true).map((p) => p.name).sort().join();
  if (inRoute !== declared) fail('path-parameters', `ruta [${inRoute}] y parámetros [${declared}] difieren`);

  if (!spec['x-permissions']?.length) fail('permissions', 'falta x-permissions');
  if (!['explicit', 'not_required'].includes(spec['x-confirmation-policy'])) fail('confirmation', 'x-confirmation-policy inválida');
  if (typeof spec['x-agent']?.exposed !== 'boolean') fail('agent', 'falta x-agent.exposed');
  if (spec['x-delivery-state'] !== 'declared') fail('delivery-state', `estado ${spec['x-delivery-state']}, se esperaba declared`);
  if (!spec['x-effect'] || isQuery !== (method === 'GET')) fail('effect', `x-effect=${spec['x-effect']} no corresponde a ${method}`);
  if (requiresHeader('Idempotency-Key') === isQuery) {
    fail('idempotency-key', isQuery ? 'una consulta exige Idempotency-Key' : 'falta la cabecera obligatoria Idempotency-Key');
  }
  if (requiresHeader('X-Confirmation-Id') !== isExplicit) {
    fail('confirmation-header', isExplicit ? 'falta la cabecera obligatoria X-Confirmation-Id' : 'X-Confirmation-Id sin política explicit');
  }

  const statuses = Object.keys(spec.responses ?? {});
  if (statuses.filter((status) => status.startsWith('2')).length !== 1) fail('responses', 'se espera exactamente una respuesta 2xx');
  if ((spec['x-modality'] === 'async') !== statuses.includes('202')) fail('responses', '202 y x-modality=async no coinciden');
  for (const status of ['401', '403']) if (!statuses.includes(status)) fail('responses', `falta la respuesta ${status}`);
  for (const status of statuses) {
    const type = status.startsWith('2') ? 'application/json' : 'application/problem+json';
    if (!spec.responses[status].content?.[type]?.schema) fail('responses', `${status} sin esquema ${type}`);
  }
}

function checkExamples(operation, matches, report) {
  let count = 0;
  const check = (container, path, label, inspect) => {
    for (const [type, media] of Object.entries(container?.content ?? {})) {
      const examples = examplesOf(media);
      if (!examples.length) report(operation.id, 'example', `${label} no tiene ejemplo`);
      for (const [name, value] of examples) {
        count += 1;
        const error = matches([...path, 'content', type, 'schema'], value);
        if (error) report(operation.id, 'example', `${label} (${name}): ${error}`);
        inspect?.(name, value);
      }
    }
  };
  check(operation.spec.requestBody, [...operation.path, 'requestBody'], 'solicitud');
  for (const [status, response] of Object.entries(operation.spec.responses ?? {})) {
    check(response, [...operation.path, 'responses', status], `respuesta ${status}`, (name, value) => {
      if (status.startsWith('2')) return;
      if (value?.status !== Number(status)) report(operation.id, 'example', `${status} (${name}) declara status=${value?.status}`);
    });
  }
  return count;
}

const cells = (line) => line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());

function parseSheet(markdown, prefix) {
  const lines = markdown.split(/\r?\n/);
  const sheet = new Map();
  const start = lines.findIndex((line) => line.startsWith('### 3.1 '));
  const end = lines.findIndex((line) => line.startsWith('### 3.2 '));
  for (const line of lines.slice(start, end)) {
    const [id, route, , access, agent] = cells(line);
    if (!/^[a-z]+_[a-z_]+$/.test(id ?? '')) continue;
    const [method, relative] = route.split(' ');
    const [permission, confirmation] = access.split(' / ');
    sheet.set(id, { method, route: prefix + relative, permission, confirmation, agent: agent === 'sí', fields: null });
  }
  let current = null;
  for (const line of lines) {
    if (line.startsWith('#')) {
      const id = line.match(/^#### (\S+)$/)?.[1];
      current = id ? sheet.get(id) : null;
      if (id && !current) sheet.set(id, (current = { fields: null }));
      if (current) current.fields = {};
    } else if (current && line.startsWith('|')) {
      const [name, value] = cells(line);
      current.fields[name] = value;
    }
  }
  return sheet;
}

function checkSheet(operations, sheet, sheetFile, report) {
  const fail = (id, message) => report(id, 'sheet', `${sheetFile}: ${message}`);
  for (const id of sheet.keys()) if (!operations.some((operation) => operation.id === id)) fail(id, 'operación ausente en OpenAPI');
  for (const { id, method, route, spec } of operations) {
    const row = sheet.get(id);
    if (!row?.fields || !row.method) {
      fail(id, 'falta la fila del resumen o la ficha');
      continue;
    }
    const codes = Object.entries(spec.responses ?? {})
      .filter(([status]) => !status.startsWith('2'))
      .flatMap(([status, response]) => (response.description ?? '').split(' | ').map((code) => `${status} ${code}`));
    const documentedCodes = [...(row.fields.Errores ?? '').matchAll(/\b([45]\d\d) ([A-Z_]+)\b/g)].map((m) => `${m[1]} ${m[2]}`);
    const compare = (label, documented, contract) => {
      if (documented !== contract) fail(id, `${label}: ficha «${documented}», OpenAPI «${contract}»`);
    };
    compare('ruta del resumen', `${row.method} ${row.route}`, `${method} ${route}`);
    compare('ruta de la ficha', row.fields['Método y ruta']?.replaceAll('`', ''), `${method} ${route}`);
    compare('permiso', row.permission, spec['x-permissions']?.join());
    compare('confirmación', row.confirmation, spec['x-confirmation-policy']);
    compare('agente', row.agent, spec['x-agent']?.exposed);
    compare('timeout', row.fields['Tiempo y límites']?.match(/Timeout de la llamada: (\d+) ms/)?.[1], String(spec['x-initial-timeout-ms']));
    compare('errores', documentedCodes.sort().join(), codes.sort().join());
  }
}

async function checkOpenApi(directory, service, report) {
  const document = JSON.parse(readFileSync(join(directory, service.openapi), 'utf8'));
  const operations = operationsOf(document);
  if (document.openapi !== '3.1.1') report(null, 'version', `openapi=${document.openapi}`);
  if (document['x-service-id'] !== service.id) report(null, 'service-id', `x-service-id=${document['x-service-id']}`);
  if (document['x-integration-state'] !== 'draft') report(null, 'draft', `x-integration-state=${document['x-integration-state']}`);

  const references = checkReferences(document, operations, report);
  const result = await new Validator({ strict: false }).validate(structuredClone(document));
  if (!result.valid) report(null, 'openapi-schema', JSON.stringify(result.errors));

  const matches = createSchemaChecker(Ajv2020, document);
  let examples = 0;
  for (const operation of operations) {
    checkOperation(operation, service, (...finding) => report(...finding));
    examples += checkExamples(operation, matches, report);
  }
  checkSheet(operations, parseSheet(readFileSync(join(directory, service.sheet), 'utf8'), service.prefix), service.sheet, report);
  return { operations, references, examples, version: document.info?.version };
}

function checkAsyncApi(directory, report) {
  const document = JSON.parse(readFileSync(join(directory, ASYNCAPI), 'utf8'));
  if (document.asyncapi !== '3.0.0') report(null, 'version', `asyncapi=${document.asyncapi}`);
  if (document['x-service-ids']?.join() !== SERVICES.map((s) => s.id).join()) report(null, 'service-id', `x-service-ids=${document['x-service-ids']}`);
  if (document['x-transport-state'] !== 'pending') report(null, 'draft', `x-transport-state=${document['x-transport-state']}`);
  const references = checkReferences(document, [], report);

  const ajv = new Ajv({ strict: false, allErrors: true, validateFormats: false });
  const validate = ajv.compile(require('@asyncapi/specs/schemas/3.0.0-without-$id.json'));
  if (!validate(document)) report(null, 'asyncapi-schema', ajv.errorsText(validate.errors));

  const matches = createSchemaChecker(Ajv, document);
  let examples = 0;
  for (const [name, message] of Object.entries(document.components?.messages ?? {})) {
    if (!message.examples?.length) report(name, 'example', 'mensaje sin ejemplo');
    for (const example of message.examples ?? []) {
      examples += 1;
      const error = matches(['components', 'messages', name, 'payload'], example.payload);
      if (error) report(name, 'example', `${example.name}: ${error}`);
    }
  }
  const reserved = Object.values(document.operations ?? {}).filter((o) => o['x-contract-state'] === 'reserved').length;
  return { references, examples, channels: Object.keys(document.channels ?? {}).length, reserved, version: document.info?.version };
}

// Line endings are normalised so the fingerprint is the same on Windows and Unix checkouts.
const fingerprint = (path) =>
  createHash('sha256').update(readFileSync(path, 'utf8').replaceAll('\r\n', '\n')).digest('hex');

export function currentFingerprints(directory) {
  return Object.fromEntries(
    PACKAGE_FILES.map((file) => [file, existsSync(join(directory, file)) ? fingerprint(join(directory, file)) : null]),
  );
}

export async function verifyPackage(directory, recorded) {
  const findings = [];
  const reporter = (file) => (operation, rule, message) => findings.push({ file, operation, rule, message });
  const services = {};
  for (const service of SERVICES) {
    const report = reporter(service.openapi);
    if (existsSync(join(directory, service.openapi))) services[service.id] = await checkOpenApi(directory, service, report);
    else report(null, 'missing-file', 'el documento no está en el paquete');
  }
  const messages = checkAsyncApi(directory, reporter(ASYNCAPI));

  const operations = Object.values(services).flatMap((service) => service.operations);
  const seen = new Set();
  for (const { id } of operations) {
    if (seen.has(id)) reporter('paquete')(id, 'duplicate-operation', 'operationId repetido');
    seen.add(id);
  }
  const hasHeader = (operation, name) => operation.parameters.some((p) => p.in === 'header' && p.name === name && p.required);
  const counts = {
    ...Object.fromEntries(SERVICES.map((s) => [`operations ${s.id}`, services[s.id]?.operations.length ?? 0])),
    'agent candidates': operations.filter((o) => o.spec['x-agent']?.exposed).length,
    'explicit confirmations': operations.filter((o) => hasHeader(o, 'X-Confirmation-Id')).length,
    'idempotency keys': operations.filter((o) => hasHeader(o, 'Idempotency-Key')).length,
    channels: messages.channels,
    'reserved channels': messages.reserved,
    'HTTP examples': Object.values(services).reduce((total, s) => total + s.examples, 0),
    'message examples': messages.examples,
  };
  for (const [name, expected] of Object.entries(EXPECTED)) {
    if (counts[name] !== expected) reporter('paquete')(null, 'inventory', `${name}: ${counts[name]}, se esperaban ${expected}`);
  }
  const current = currentFingerprints(directory);
  for (const file of recorded ? PACKAGE_FILES : []) {
    if (current[file] !== recorded[file]) reporter(file)(null, 'fingerprint', 'el contenido no coincide con fingerprints.json');
  }
  const references = Object.fromEntries([
    ...Object.entries(services).map(([id, s]) => [id, s.references]),
    ['asyncapi', messages.references],
  ]);
  return { findings, counts, references };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const directory = join(here, '..');
  const manifest = join(here, 'fingerprints.json');
  if (process.argv.includes('--update-fingerprints')) {
    writeFileSync(manifest, `${JSON.stringify(currentFingerprints(directory), null, 2)}\n`);
  }
  const { findings, counts, references } = await verifyPackage(directory, JSON.parse(readFileSync(manifest, 'utf8')));
  console.log('Inventario (obtenido / esperado)');
  for (const [name, expected] of Object.entries(EXPECTED)) console.log(`  ${name}: ${counts[name]} / ${expected}`);
  console.log(`Referencias internas: ${JSON.stringify(references)}`);
  for (const { file, operation, rule, message } of findings) {
    console.error(`FALLO ${file}${operation ? ` · ${operation}` : ''} · ${rule}: ${message}`);
  }
  console.log(findings.length ? `${findings.length} defectos.` : 'Paquete contractual verificado.');
  process.exitCode = findings.length ? 1 : 0;
}
