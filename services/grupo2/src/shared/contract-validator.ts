import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { CallInput } from './http.js';
import { OPERATIONS, type OperationId, policyOf } from './operations.js';
import { type FieldError, ProblemException } from './problem.js';

/** PostgreSQL stores neither NUL nor unpaired surrogates. */
const UNSTORABLE = /\0|\p{Surrogate}/u;

export function containsUnstorable(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length) {
    const item = pending.pop();
    if (typeof item === 'string' && UNSTORABLE.test(item)) return true;
    if (item && typeof item === 'object') {
      for (const [key, child] of Object.entries(item)) {
        if (UNSTORABLE.test(key)) return true;
        pending.push(child);
      }
    }
  }
  return false;
}

interface Parameter {
  name: string;
  in: 'path' | 'query' | 'header';
  required?: boolean;
  schema: object;
}

interface OperationSpec {
  parameters?: Parameter[];
  requestBody?: { content: { 'application/json': { schema: object } } };
}

interface Validators {
  path: ValidateFunction;
  query: ValidateFunction | null;
  body: ValidateFunction | null;
}

// src/shared and dist/shared are equally deep, so this resolves in both.
const CONTRACTS = join(import.meta.dirname, '../../../../contracts/grupo2');
const DOCUMENTS = { 'g2.boomerang': 'boomerang.openapi.json', 'g2.refcheck': 'refcheck.openapi.json' } as const;

// Document text whose length limit is a payload limit (413). Any other long field is invalid input (422).
const DOCUMENT_TEXT: Partial<Record<OperationId, string>> = { refcheck_iniciar_auditoria: '/source/text' };

const escapePointer = (token: string) => encodeURIComponent(token.replaceAll('~', '~0').replaceAll('/', '~1'));

// Ajv messages quote the schema and never the received value.
const toFieldError = ({ instancePath, params, message }: ErrorObject): FieldError => {
  const property: unknown = params.missingProperty;
  return { path: typeof property === 'string' ? `${instancePath}/${property}` : instancePath || '/', message: message ?? 'inválido' };
};

/** Validates input against the published OpenAPI documents, so the code holds no second copy of the schemas. */
@Injectable()
export class ContractValidator {
  private readonly validators: Map<OperationId, Validators>;

  constructor() {
    const bodies = new Ajv2020({ strict: false, strictNumbers: true });
    const parameters = new Ajv2020({ strict: false, strictNumbers: true, coerceTypes: true, useDefaults: true });
    for (const ajv of [bodies, parameters]) addFormats.default(ajv);

    const documents = Object.fromEntries(
      Object.entries(DOCUMENTS).map(([service, file]) => {
        const document = JSON.parse(readFileSync(join(CONTRACTS, file), 'utf8')) as { paths: Record<string, Record<string, OperationSpec>> };
        bodies.addSchema(document, service, undefined, false);
        return [service, document];
      }),
    );

    this.validators = new Map(
      (Object.keys(OPERATIONS) as OperationId[]).map((id) => {
        const { service, path, method } = policyOf(id);
        const spec = documents[service]?.paths[path]?.[method.toLowerCase()];
        if (!spec) throw new Error(`${id} is not in ${DOCUMENTS[service]}`);
        const compileParameters = (location: Parameter['in']) => {
          const declared = (spec.parameters ?? []).filter((parameter) => parameter.in === location);
          return parameters.compile({
            type: 'object',
            additionalProperties: false,
            properties: Object.fromEntries(declared.map((parameter) => [parameter.name, parameter.schema])),
            required: declared.filter((parameter) => parameter.required).map((parameter) => parameter.name),
          });
        };
        const pointer = ['paths', path, method.toLowerCase(), 'requestBody', 'content', 'application/json', 'schema'].map(escapePointer).join('/');
        return [
          id,
          {
            path: compileParameters('path'),
            query: spec.parameters?.some((parameter) => parameter.in === 'query') ? compileParameters('query') : null,
            body: spec.requestBody ? bodies.compile({ $ref: `${service}#/${pointer}` }) : null,
          },
        ];
      }),
    );
  }

  validate(id: OperationId, raw: CallInput): CallInput {
    if (containsUnstorable(raw)) {
      throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
    }
    const validators = this.validators.get(id);
    if (!validators) throw new ProblemException('ACCESS_DENIED');
    const path = { ...raw.path };
    const query = validators.query ? { ...raw.query } : {};

    // An impossible identifier is an unknown resource; several operations do not declare 422.
    if (!validators.path(path)) throw new ProblemException('RESOURCE_NOT_FOUND');
    if (validators.query && !validators.query(query)) {
      throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', { errors: (validators.query.errors ?? []).map(toFieldError) });
    }
    // strictNumbers does not cover coerced text such as 1e400.
    const infinite = Object.keys(query).find((name) => typeof query[name] === 'number' && !Number.isFinite(query[name]));
    if (infinite) throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', { errors: [{ path: `/${infinite}`, message: 'must be finite' }] });
    if (!validators.body) return { path, query, body: undefined };
    if (!validators.body(raw.body)) {
      const errors = validators.body.errors ?? [];
      if (errors.some((error) => error.keyword === 'maxLength' && error.instancePath === DOCUMENT_TEXT[id])) throw new ProblemException('PAYLOAD_TOO_LARGE');
      throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', { errors: errors.map(toFieldError) });
    }
    return { path, query, body: raw.body };
  }
}
