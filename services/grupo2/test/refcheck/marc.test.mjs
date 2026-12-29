import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parseMarc } from '../../dist/refcheck/catalog/marc.js';
import { samples, controls } from './marc-fixtures.mjs';

const spec = JSON.parse(readFileSync(new URL('../../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'));
const validate = new Ajv2020({ strict: false }).compile(spec.components.schemas.BibRecord);
const read = (xml, id = '66807') => parseMarc(Buffer.from(xml), id);
const normalize = value => String(value).normalize('NFC').replace(/\.$/, '');
const xml = samples['66807'];
const record = xml.slice(xml.indexOf('<record'));
const ns = 'http://www.loc.gov/MARC21/slim';

for (const [id, expected] of Object.entries(controls)) {
  test('RC-07 · SIB ' + id + ' matches seven independent controls', () => {
    const preview = read(samples[id], id);
    const { record: bib, tutors, callNumber, degree } = preview;
    assert.ok(validate(bib), JSON.stringify(validate.errors));
    assert.deepEqual([bib.title, bib.authors[0], bib.year, callNumber, tutors[0], degree, bib.container].map(normalize),
      [...expected, 'Universidad Católica Andrés Bello'].map(normalize));
    assert.equal(preview.kind, 'thesis');
    assert.equal(preview.sourceId, id);
    assert.notEqual(preview.controlNumber, id);
    assert.equal(bib.authors.length, 1);
    assert.ok(!bib.authors.includes(tutors[0]));
    assert.deepEqual([bib.pages, bib.volume, bib.doi, bib.isbn], [null, null, null, null]);
    assert.match(preview.sha256, /^[0-9a-f]{64}$/);
    assert.equal(JSON.stringify(preview).includes('example.invalid'), false);
    if (id !== '71393') assert.deepEqual(preview.warnings, []);
  });
}

test('RC-07 · keeps conflicting contributors for review, not as authors', () => {
  const preview = read(samples['71393'], '71393');
  assert.deepEqual(preview.pending, ['Filacchione Mc Master, Eduardo']);
  assert.deepEqual([...preview.warnings].sort((a, b) => a.localeCompare(b)), ['language_conflict', 'role_missing_700']);
  assert.equal(preview.language, 'spa');
  assert.equal(read(xml).linkCount, 2);
  assert.equal(read(xml).extent, '2 v.');
  const noLinks = read(samples['76549'], '76549');
  assert.equal(noLinks.language, 'spa');
  assert.equal(noLinks.linkCount, 0);
  assert.equal(noLinks.record.authors[0], 'Rosales Q., Carlos E.');
});

test('RC-07 · accepts exactly one prefixed MARC record and XML character references', () => {
  const prefixed = record.replace('xmlns=', 'xmlns:m=').replace(/<(\/?)([a-z]+)/g, '<$1m:$2');
  const input = '<collection xmlns="' + ns + '">' + prefixed + '</collection>';
  assert.deepEqual(read(input).record, read(xml).record);
  const amended = read(xml.replace('Ambiente', 'Dise&#xF1;o &amp; aplicaci&#243;n'));
  assert.ok(amended.record.title.startsWith('Diseño & aplicación'));
});

test('RC-07 · preserves identifiers only from approved fields, year precedence, call numbers and contributors', () => {
  const extra = [
    '<datafield tag="700"><subfield code="a">Coautor, J.</subfield><subfield code="4">aut</subfield></datafield>',
    '<datafield tag="024"><subfield code="a">ignore</subfield><subfield code="2">other</subfield></datafield>',
    '<datafield tag="024"><subfield code="a">https://doi.org/10.9999/Demo</subfield><subfield code="2">doi</subfield></datafield>',
    '<datafield tag="020"><subfield code="a">9780306406157</subfield></datafield>',
    '<datafield tag="952"><subfield code="o">OTHER</subfield><subfield code="p">private-barcode</subfield></datafield>',
    '<datafield tag="264"><subfield code="c">[2004]</subfield></datafield>',
  ].join('');
  const preview = read(xml.replace('</record>', extra + '</record>'));
  assert.equal(preview.record.authors[1], 'Coautor, J.');
  assert.equal(preview.record.doi, '10.9999/demo');
  assert.equal(preview.record.isbn, '9780306406157');
  assert.equal(preview.record.year, 2004);
  assert.equal(preview.callNumber, null);
  assert.ok(preview.warnings.includes('year_conflict'));
  assert.ok(preview.warnings.includes('multiple_call_numbers'));
  assert.ok(!JSON.stringify(preview).includes('private-barcode'));
  assert.equal(read(xml.replaceAll('tag="952"', 'tag="950"')).callNumber, 'TESIS II2003 M37');
});

test('RC-07 · contradictory 999$c fails, missing 999$c requires origin review', () => {
  assert.throws(() => read(xml, '999'));
  assert.throws(() => read(xml.replace('>66807<', '>66807/<')), /MARC_ID_MISMATCH/);
  assert.throws(() => read(xml, '0'));
  const incomplete = read(xml.replace('tag="999"', 'tag="998"'));
  assert.equal(incomplete.sourceId, null);
  assert.ok(incomplete.warnings.includes('missing_999c'));
});

test('RC-07 · fails closed on malformed XML, unsafe declarations, markup and ambiguous input', () => {
  const wrap = content => '<collection xmlns="' + ns + '">' + content + '</collection>';
  for (const invalid of [
    '', '   ', '<html></html>', '{}', '<!DOCTYPE record>' + record, record + record,
    '<?xml version="1.0"standalone="no"?>' + record,
    '<!DOCTYPE record [<!ENTITY x SYSTEM "file:///example">]>' + record.replace('Ambiente', '&x;'),
    record.replace('Ambiente', '&noEntity;'), record.replace('Ambiente', '&#0;'),
    record.replace('Ambiente', '<nested/>'), record.replace('Ambiente', 'A & B'),
    record.replace('Ambiente', '\0'), record.replace('Ambiente', ']]>'),
    record.replace('tag="999"', 'tag="999" tag="245"'), record.replace(ns, 'urn:elsewhere'),
    record.replace('<datafield', '<datafield xmlns="urn:wrong"'), record.replace('</datafield>', '</subfield>'),
    record.replace('Tesis de grado', 'Revista'), record + 'trailing', wrap(''), wrap(record + record),
    Buffer.from([0xff, 0xfe]), Buffer.alloc(2_000_001, 32),
  ]) assert.throws(() => read(invalid));
});
