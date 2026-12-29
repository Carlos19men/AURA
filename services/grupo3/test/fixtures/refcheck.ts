import { readFileSync } from 'node:fs';

const api = JSON.parse(
  readFileSync(new URL('../../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'),
);
export const example = (suffix: string) =>
  structuredClone(
    api.paths['/api/v1/refcheck/auditorias/{auditId}' + suffix].get.responses['200'].content[
      'application/json'
    ].example,
  );

export function verifiedAudit() {
  const header = example(''),
    page = example('/referencias');
  const item = page.data.items[0];
  page.data.items = [item];
  const doi = item.matchedRecord.record.doi;
  const summary = header.data.summary;
  summary.total = 1;
  summary.byStatus = Object.fromEntries(
    Object.keys(summary.byStatus).map((key) => [key, key === 'verified' ? 1 : 0]),
  );
  summary.needsManualReview = 0;
  Object.assign(item, { status: 'verified', discrepancies: [], needsManualReview: false });
  item.parsed.year = item.matchedRecord.record.year;
  page.data.page.nextCursor = null;
  const operation = structuredClone(
    api.paths['/api/v1/refcheck/operaciones/{operationId}'].get.responses['200'].content['application/json']
      .example,
  );
  const { auditId } = header.data;
  Object.assign(operation.data, {
    status: 'succeeded',
    progress: null,
    resultRefs: [{ kind: 'audit', resourceId: auditId, url: '/api/v1/refcheck/auditorias/' + auditId }],
  });
  return { header, page, item, doi, operation };
}
