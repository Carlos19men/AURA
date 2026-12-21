import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exampleChecks, eventChecks } from './contracts.js';

const read = (file: string) =>
  JSON.parse(readFileSync(new URL('../../../contracts/' + file, import.meta.url), 'utf8'));
const chrono = read('grupo3/chronostudy.openapi.json');
const veritas = read('grupo3/veritas.openapi.json');
const incoming = read('grupo3/grupo3.asyncapi.json');
const producer = read('grupo1/grupo1.asyncapi.json');

describe('OpenAPI examples', () => {
  const checks = [...exampleChecks(chrono), ...exampleChecks(veritas)];
  it('covers the seven proposed operations', () => {
    expect([...new Set(checks.map((c) => c.operation))].sort()).toEqual([
      'chronostudy_create',
      'chronostudy_export',
      'chronostudy_read',
      'chronostudy_revise',
      'veritas_audit',
      'veritas_export',
      'veritas_status',
    ]);
    expect(checks.length).toBeGreaterThanOrEqual(74);
  });
  for (const check of checks) it(check.name, () => check.run());
  it('identifies the affected operation and missing field', () => {
    const changed = structuredClone(chrono);
    delete changed.paths['/api/v1/chronostudy/planes'].post.requestBody.content['application/json'].example
      .periodId;
    expect(() => exampleChecks(changed).forEach((c) => c.run())).toThrow(/chronostudy_create.*periodId/);
  });
});

describe('SyncAcademia payloads', () => {
  const events = eventChecks(incoming, producer);
  it('covers the three expected subscriptions', () => {
    expect(events.map((e) => e.name).sort()).toEqual(['event_01', 'event_02', 'event_04']);
  });
  for (const event of events)
    it(event.name + ' accepts the producer sample and rejects missing fields', () => event.run());
});
