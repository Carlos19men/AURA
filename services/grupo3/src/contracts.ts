import { readFileSync } from 'node:fs';
import { Ajv2020, type AnySchemaObject } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

export function validator<T = unknown>(schema: AnySchemaObject, schemas: Record<string, AnySchemaObject>) {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats.default(ajv);
  return ajv.compile<T>({ ...schema, components: { schemas } });
}

export function contract<T>(service: 'chronostudy' | 'veritas', name: string) {
  const path = new URL('../../../contracts/grupo3/' + service + '.openapi.json', import.meta.url);
  const { components } = JSON.parse(readFileSync(path, 'utf8'));
  return validator<T>({ $ref: '#/components/schemas/' + name }, components.schemas);
}
