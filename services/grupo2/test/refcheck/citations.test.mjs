import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import formats from 'ajv-formats';
import { splitDocument, LocalDocuments } from '../../dist/refcheck/documents/reader.js';
import { GoogleDocuments } from '../../dist/refcheck/documents/google.js';
import { segment } from '../../dist/refcheck/intake/segment.js';
import { crossCheck, inspectCitations } from '../../dist/refcheck/citations/check.js';
import { parse } from '../../dist/refcheck/analysis/parse.js';

const spec = JSON.parse(readFileSync(new URL('../../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'));
const validate = formats(new Ajv2020({ strict: false })).compile({ ...spec.components.schemas.CitationCheck, components: spec.components });
const refs = ['Vega, A. (2022). Redes del Orinoco.', 'Paz, B. (2021). Mapas de Caracas.']
  .map((rawText, i) => ({ referenceId: 'r' + i, position: i + 1, parsed: parse(rawText) }));

test('IEEE counts repeated orphans and excludes surrounding text', () => {
  const check = crossCheck('PRIVADO [1], [3], [3]', 'ieee', refs);
  assert.ok(validate(check));
  assert.deepEqual(check.citationsWithoutReference, [{ marker: '[3]', occurrences: 2 }]);
  assert.deepEqual(check.uncitedReferences, [{ referenceId: 'r1', position: 2 }]);
  assert.ok(!JSON.stringify(check).includes('PRIVADO'));
  assert.equal(crossCheck(null, 'ieee', refs).applicable, false);
  assert.equal(crossCheck('[1] [2]', 'ieee', refs).applicable, true);
});

test('APA matches narrative and parenthetical markers, flags ambiguous surnames', () => {
  const body = 'Vega (2022) y (Paz, 2021) más (Díaz, 2024).';
  const check = crossCheck(body, 'apa', refs);
  assert.deepEqual(check.uncitedReferences, []);
  assert.deepEqual(check.citationsWithoutReference, [{ marker: '(Díaz, 2024)', occurrences: 1 }]);
  const both = crossCheck('(Paz, 2021)', 'apa', [...refs, { ...refs[1], referenceId: 'r3', position: 3 }]);
  assert.equal(both.citationsWithoutReference.length, 1);
  assert.equal(both.uncitedReferences.length, 3);
});

test('document and marker limits, missing section, unsupported file', () => {
  assert.throws(() => splitDocument('x'.repeat(1000001)), /DOCUMENT_TOO_LARGE/);
  assert.throws(() => splitDocument('no section'), /REFERENCES_SECTION_NOT_FOUND/);
  assert.throws(() => splitDocument('\0References'), /INVALID_OR_INSUFFICIENT_INPUT/);
  const check = crossCheck('[3] '.repeat(5001), 'ieee', refs);
  assert.equal(check.truncated, true);
  assert.equal(check.citationsWithoutReference[0].occurrences, 5000);
});

test('document authorization binds owner, connection and selected file', () => {
  const reader = new LocalDocuments();
  const selection = { kind: 'google_docs', connectionId: 'demo-local', externalDocumentId: 'demo-ieee' };
  assert.ok(reader.read('student-a', selection).includes('[3]'));
  assert.throws(() => reader.read('other', selection), /EXTERNAL_AUTHORIZATION_REQUIRED/);
  assert.throws(() => reader.read('student-a', { ...selection, externalDocumentId: 'https://example.org' }), /EXTERNAL_AUTHORIZATION_REQUIRED/);
  reader.revoke();
  assert.throws(() => reader.read('student-a', selection), /EXTERNAL_AUTHORIZATION_REQUIRED/);
});

const examples = ['Vega, A. (2020). Uno.', 'Paz, B. (2021). Dos.', 'Ríos, C. (2022). Tres.']
  .map((raw, i) => ({ referenceId: 'example-' + i, position: i + 1, parsed: parse(raw) }));

test('RC-05 recognizes grouped IEEE positions, inclusive ranges and locators', () => {
  for (const body of ['[1, 2] y [1-3]', '[1, 2–3]', '[1]–[3]', '[1, p. 4] y [2, 3]']) {
    const result = crossCheck(body, 'ieee', examples);
    assert.ok(validate(result));
    assert.deepEqual(result.uncitedReferences, [], body);
    assert.deepEqual(result.citationsWithoutReference, [], body);
  }
  const result = crossCheck('PRIVADO [1, 4] [1, 4] [2–3]', 'ieee', examples);
  assert.deepEqual(result.citationsWithoutReference, [{ marker: '[1, 4]', occurrences: 2 }]);
  assert.deepEqual(result.uncitedReferences, []);
  assert.equal(JSON.stringify(result).includes('PRIVADO'), false);
});

test('RC-05 checks each APA work and disambiguates coauthors without counting pages as years', () => {
  for (const [body, uncited] of [
    ['(Vega, 2020; Paz, 2021)', [3]], ['(Vega & Paz, 2020)', [2, 3]],
    ['(Vega, 2020, p. 4)', [2, 3]], ['(Vega, 2020, pp. 4–6; Paz, 2021; Rios, 2022)', []],
    ['Vega y Paz (2020) y Ríos (2022, p. 9)', [2]], ['(Vega et al., 2020)', [2, 3]],
  ]) {
    const result = crossCheck(body, 'apa', examples);
    assert.ok(validate(result));
    assert.deepEqual(result.uncitedReferences.map(x => x.position), uncited, body);
    assert.deepEqual(result.citationsWithoutReference, [], body);
  }
  const both = ['Vega, A. & Paz, B. (2020). Uno.', 'Vega, A. & Ríos, C. (2020). Dos.']
    .map((raw, i) => ({ referenceId: 'both-' + i, position: i + 1, parsed: parse(raw) }));
  assert.deepEqual(crossCheck('(Vega & Ríos, 2020)', 'apa', both).uncitedReferences, [{ referenceId: 'both-0', position: 1 }]);
  const missing = crossCheck('PRIVADO (Vega, 2020; Sol, 2024, p. 6)', 'apa', examples);
  assert.deepEqual(missing.citationsWithoutReference, [{ marker: 'Sol, 2024, p. 6', occurrences: 1 }]);
});

test('RC-05 bounds oversized ranges and grouped markers and never emits oversized excerpts', () => {
  const huge = crossCheck('[1-99999]', 'ieee', examples);
  assert.ok(validate(huge));
  assert.equal(huge.truncated, true);
  const exact = crossCheck('[1,2]'.repeat(2500), 'ieee', examples);
  assert.equal(exact.truncated, true);
  assert.ok(validate(crossCheck('[' + '1,'.repeat(350) + '9]', 'unknown', examples)));
});

test('RC-05 flags partial coverage for unsupported, ambiguous or truncated markers only', () => {
  assert.equal(inspectCitations('[1, 2] [1–3]', 'ieee', examples).incomplete, false);
  assert.equal(inspectCitations('(Vega, 2020; Paz, 2021, p. 5)', 'apa', examples).incomplete, false);
  assert.equal(inspectCitations('(Vega & Paz, 2020)', 'apa', examples).incomplete, true);
  assert.equal(inspectCitations('[3–1]', 'ieee', examples).incomplete, true);
  assert.equal(inspectCitations('[1-99999]', 'ieee', examples).incomplete, true);
  const unknown = inspectCitations('[1, 2] (Vega, 2020; Ríos, 2022)', 'unknown', examples);
  assert.deepEqual(unknown.report.uncitedReferences, []);
  assert.equal(unknown.incomplete, false);
});

const picked = { kind: 'google_docs', connectionId: 'demo-local', externalDocumentId: 'demo-ieee' };
const paragraph = (...runs) => ({ paragraph: { elements: runs.map(content => ({ textRun: { content } })) } });
function heading(namedStyleType, ...runs) {
  const block = paragraph(...runs);
  block.paragraph.paragraphStyle = { namedStyleType };
  return block;
}
const tab = (content, childTabs = []) => ({ documentTab: { body: { content } }, childTabs });
const payload = (...tabs) => ({ documentId: picked.externalDocumentId, tabs });
function docs(get, overrides = {}) {
  const grant = { ...picked, owner: 'student-a', signal: new AbortController().signal, expiresAt: Date.now() + 60_000, get, ...overrides };
  return new GoogleDocuments(async () => grant);
}

test('RC-05 reads a selected Google document in tab order, keeps split runs and isolates the references', async () => {
  let calls = 0;
  const reader = docs(async (url, init) => {
    calls++;
    const target = new URL(url);
    assert.equal(target.origin + target.pathname, 'https://docs.googleapis.com/v1/documents/demo-ieee');
    assert.equal(target.searchParams.get('includeTabsContent'), 'true');
    assert.equal(target.searchParams.get('suggestionsViewMode'), 'PREVIEW_WITHOUT_SUGGESTIONS');
    assert.deepEqual([init.method, init.redirect, init.cache], ['GET', 'error', 'no-store']);
    const table = { tableRows: [{ tableCells: [{ content: [paragraph('PRIVADO [', '3], [3].\n')] }] }] };
    const notes = heading('HEADING_1', 'Notas finales\n');
    return Response.json(payload(
      tab([{ sectionBreak: {} }, { tableOfContents: { content: [paragraph('Referencias\n')] } }, paragraph('Texto [1].\n')], [
        tab([{ table }]),
        tab([paragraph('Refer', 'encias\n'), paragraph('[1] A. Vega, “Redes”, 2022.\n'), paragraph('[2] B. Paz, “Mapas”, 2021.\n'),
          notes, paragraph('PRIVADO\n')]),
      ]),
      tab([paragraph('NOTA PRIVADA\n')]),
    ));
  });
  await reader.authorize('student-a', picked);
  assert.equal(calls, 0);
  const { body, bibliography } = splitDocument(await reader.read('student-a', picked));
  assert.equal(calls, 1);
  assert.equal(bibliography.trim(), '[1] A. Vega, “Redes”, 2022.\n[2] B. Paz, “Mapas”, 2021.');
  const result = crossCheck(body, 'ieee', refs);
  assert.deepEqual(result.citationsWithoutReference, [{ marker: '[3]', occurrences: 2 }]);
  assert.deepEqual(result.uncitedReferences, [{ referenceId: 'r1', position: 2 }]);
  assert.doesNotMatch(JSON.stringify(result), /PRIVADO|NOTA/);
});

async function readSections(...content) {
  const reader = docs(async () => Response.json(payload(tab(content))));
  return splitDocument(await reader.read('student-a', picked));
}

const first = '[1] A. Vega, “Redes”, 2022.';
const second = '[2] B. Paz, “Mapas”, 2021.';

test('RC-05 keeps entries under nested headings without treating the headings as references', async () => {
  const { body, bibliography } = await readSections(
    paragraph('Texto [1].\n'), heading('HEADING_1', 'Refer', 'encias\n'),
    heading('HEADING_2', 'Libros\n'), paragraph(first), heading('HEADING_3', 'Artículos\n'), paragraph(second),
    heading('HEADING_1', 'Notas finales\n'), paragraph('PRIVADO\n'),
  );
  assert.deepEqual(segment(bibliography), [first, second]);
  assert.equal(body, 'Texto [1].\nNotas finales\nPRIVADO');
  assert.deepEqual(crossCheck(body, 'ieee', refs).uncitedReferences, [{ referenceId: 'r1', position: 2 }]);
});

test('RC-05 ignores empty headings and stops at a nonempty peer or higher heading', async () => {
  for (const style of ['HEADING_2', 'HEADING_1', 'TITLE']) {
    const { bibliography } = await readSections(
      heading('HEADING_2', 'Referencias\n'), paragraph(first), heading(style, ' \t\n'), paragraph(second),
      heading(style, 'Notas\n'), paragraph('PRIVADO\n'),
    );
    assert.deepEqual(segment(bibliography), [first, second]);
  }
});

test('RC-05 separates soft breaks and ends an unstyled bibliography at the next nonempty heading', async () => {
  const { bibliography } = await readSections(
    paragraph('Referencias\n'), heading('HEADING_1', '\n'), paragraph(first, '\u000b', second, '\n'),
    heading('HEADING_3', 'Notas\n'), paragraph('PRIVADO\n'),
  );
  assert.deepEqual(segment(bibliography), [first, second]);
});

test('RC-05 excludes appendices and rejects duplicate reference headings even at deeper levels', async () => {
  const start = [heading('HEADING_1', 'Referencias\n'), paragraph(first)];
  const { bibliography } = await readSections(...start, heading('HEADING_2', 'Anexos\n'), paragraph('PRIVADO\n'));
  assert.deepEqual(segment(bibliography), [first]);
  await assert.rejects(readSections(...start, heading('HEADING_2', 'Bibliografía\n')), /INVALID_OR_INSUFFICIENT_INPUT/);
});

test('RC-05 checks Picker ownership and expiry before I/O and validates the returned document identity', async () => {
  let calls = 0;
  const get = async () => { calls++; return Response.json({ ...payload(), documentId: 'other' }); };
  const reader = docs(get);
  const denied = /EXTERNAL_AUTHORIZATION_REQUIRED/;
  await assert.rejects(reader.read('other', picked), denied);
  await assert.rejects(reader.read('student-a', { ...picked, connectionId: 'different' }), denied);
  await assert.rejects(docs(get, { expiresAt: 0 }).read('student-a', picked), denied);
  for (const externalDocumentId of ['../otro', 'https://example.org', 'demo-ieee/other', 'demo-ieee?key=1']) {
    await assert.rejects(docs(get, { externalDocumentId }).read('student-a', { ...picked, externalDocumentId }), denied);
  }
  assert.equal(calls, 0);
  await assert.rejects(reader.read('student-a', picked), denied);
  assert.equal(calls, 1);
});

test('RC-05 interrupts the response body on revocation and never exposes upstream messages', async () => {
  const revoke = new AbortController();
  let cancelled = false;
  const reader = docs(async () => new Response(new ReadableStream({
    pull() { revoke.abort(new Error('PRIVADO')); },
    cancel() { cancelled = true; },
  }), { headers: { 'content-type': 'application/json' } }), { signal: revoke.signal });
  await assert.rejects(reader.read('student-a', picked), { message: 'EXTERNAL_AUTHORIZATION_REQUIRED' });
  assert.equal(cancelled, true);
  for (const status of [401, 403, 404, 503]) {
    const upstream = docs(async () => new Response('PRIVADO', { status }));
    await assert.rejects(upstream.read('student-a', picked), { message: status === 503 ? 'DEPENDENCY_UNAVAILABLE' : 'EXTERNAL_AUTHORIZATION_REQUIRED' });
  }
  await assert.rejects(docs(async () => { throw new Error('PRIVADO'); }).read('student-a', picked), { message: 'DEPENDENCY_UNAVAILABLE' });
});

test('RC-05 enforces the 16 MiB limit across chunks without Content-Length', async () => {
  const chunk = new Uint8Array(1024 * 1024).fill(32);
  let chunks = 0;
  let cancelled = false;
  const response = new Response(new ReadableStream({
    pull(controller) {
      if (++chunks <= 16) controller.enqueue(chunk);
      else if (chunks === 17) controller.enqueue(chunk.subarray(0, 1));
      else controller.error(new Error('Read past the limit'));
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 }), { headers: { 'content-type': 'application/json' } });
  assert.equal(response.headers.has('content-length'), false);
  await assert.rejects(docs(async () => response).read('student-a', picked), { message: 'DOCUMENT_TOO_LARGE' });
  assert.equal(chunks, 17);
  assert.equal(cancelled, true);
});

test('RC-05 rejects binary or incomplete documents and bounds Unicode text across tabs', async () => {
  const read = async response => docs(async () => response).read('student-a', picked);
  const text = s => tab([paragraph(s)]);
  const invalid = /INVALID_OR_INSUFFICIENT_INPUT/;
  await assert.rejects(read(new Response(new Uint8Array([0, 1]))), invalid);
  await assert.rejects(read(Response.json(payload({}))), invalid);
  await assert.rejects(read(Response.json(payload(text('Referencias\n'), text('Bibliografía\n')))), invalid);
  await assert.rejects(read(Response.json(payload(text('a\0b')))), invalid);
  await assert.rejects(read(Response.json(payload(), { headers: { 'content-length': '16777217' } })), /DOCUMENT_TOO_LARGE/);
  const large = text('🙂'.repeat(999_997) + '\n');
  assert.ok(await read(Response.json(payload(large, text('x\n')))));
  await assert.rejects(read(Response.json(payload(large, text('xy\n')))), /DOCUMENT_TOO_LARGE/);
});
