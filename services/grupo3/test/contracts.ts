import assert from 'node:assert/strict';
import type { AnySchemaObject } from 'ajv/dist/2020.js';
import { validator } from '../src/contracts.js';

type Schemas = Record<string, AnySchemaObject>;
type Sample = {
  schema: AnySchemaObject;
  example?: unknown;
  examples?: Record<string, { value: unknown }>;
};
type Content = { content: Record<string, Sample> };
type Operation = {
  operationId: string;
  parameters: (Sample & { name: string; required: boolean })[];
  requestBody?: Content & { required: boolean };
  responses: Record<string, Content>;
  'x-confirmationPolicy': string;
  'x-permission': string;
  'x-agent-alias': string;
  'x-timeoutSeconds': number;
};
export type OpenAPI = {
  components: { schemas: Schemas };
  paths: Record<string, Record<string, Operation>>;
};
type Events = {
  channels: Record<string, { address: string }>;
  operations: Record<string, { action: string; channel: { $ref: string } }>;
  components: {
    schemas: Schemas;
    messages: Record<
      string,
      {
        name: string;
        payload: { $ref: string };
        examples: { payload: Record<string, unknown> }[];
      }
    >;
  };
};

export function exampleChecks(spec: OpenAPI) {
  const checks: { operation: string; name: string; run: () => void }[] = [];
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const operation = op.operationId;
      const label = operation + ' ' + method.toUpperCase() + ' ' + path;
      const add = (key: string, sample: Sample, status?: string) => {
        const examples = sample.examples ?? { default: { value: sample.example } };
        assert(Object.keys(examples).length, label + ' lacks examples for ' + key);
        for (const [variant, { value }] of Object.entries(examples)) {
          const name = [label, key, variant].join(' ');
          checks.push({
            operation,
            name,
            run() {
              const validate = validator(sample.schema, spec.components.schemas);
              assert(validate(value), name + ' ' + JSON.stringify(validate.errors));
              if (status && Number(status) >= 400) {
                assert.equal((value as { status: number }).status, Number(status), name);
              }
            },
          });
        }
      };
      for (const param of op.parameters) add(param.name, param);
      assert.equal(op['x-confirmationPolicy'], method === 'post' ? 'explicit' : 'not_required', label);
      if (method === 'post') {
        for (const key of ['Idempotency-Key', 'X-Confirmation-Id']) {
          assert(
            op.parameters.some((p) => p.name === key && p.required),
            label + ' needs ' + key,
          );
        }
        assert(op.requestBody?.required, label + ' needs a required request body');
        add('request', op.requestBody.content['application/json']!);
      }
      for (const [status, response] of Object.entries(op.responses)) {
        const mime = Number(status) < 400 ? 'application/json' : 'application/problem+json';
        assert(response.content[mime], label + ' ' + status + ' lacks ' + mime);
        add(status, response.content[mime], status);
      }
    }
  }
  return checks;
}

export function eventChecks(consumer: Events, producer: Events) {
  return Object.entries(consumer.channels).map(([name, channel]) => ({
    name,
    run() {
      const message = consumer.components.messages[name]!;
      const schema = consumer.components.schemas[name]!;
      assert.deepEqual(channel, producer.channels[name]);
      assert.equal(message.name, channel.address);
      assert.deepEqual(message, producer.components.messages[name]);
      assert.deepEqual(schema, producer.components.schemas[name]);
      for (const [action, op] of [
        ['receive', consumer.operations['receive_' + name]],
        ['send', producer.operations['publish_' + name]],
      ] as const) {
        assert.equal(op?.action, action);
        assert.equal(op?.channel.$ref, '#/channels/' + name);
      }
      const validate = validator(message.payload, consumer.components.schemas);
      assert(message.examples.length > 0 && schema.required.length > 0);
      for (const { payload } of message.examples) {
        assert(validate(payload), name + ' ' + JSON.stringify(validate.errors));
        for (const key of schema.required as string[]) {
          const incomplete = { ...payload };
          delete incomplete[key];
          assert(!validate(incomplete), name + ' accepted a missing ' + key);
        }
      }
    },
  }));
}
