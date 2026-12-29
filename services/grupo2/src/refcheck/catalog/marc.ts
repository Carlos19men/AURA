import { createHash } from 'node:crypto';
import type { BibRecord } from '../analysis/parse.js';

const namespace = 'http://www.loc.gov/MARC21/slim';
const xmlSpace = /^[\x20\t\r\n]*$/;
const maxBytes = 2_000_000;
const entities = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"]]);

function invalid(): never {
  throw new Error('INVALID_MARCXML');
}

// Accept only built-in XML entities and valid XML 1.0 character references.
// One pass only: "&amp;lt;" represents the literal string "&lt;".
function decode(text: string) {
  return text.replace(/&(#x[\da-fA-F]{1,6}|#\d{1,7}|[a-z]{2,4});|&/g, (_, key: string | undefined) => {
    if (!key) return invalid();
    if (!key.startsWith('#')) return entities.get(key) ?? invalid();
    const n = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    if ((n < 32 && n !== 9 && n !== 10 && n !== 13) || (n >= 0xd800 && n <= 0xdfff) ||
        n === 0xfffe || n === 0xffff || n > 0x10ffff) return invalid();
    return String.fromCodePoint(n);
  });
}

interface Element {
  name: string;
  attributes: Map<string, string>;
  children: Element[];
  text: string;
}

// Restricted UTF-8 MARC21 profile, not general XML. Only collection → record →
// datafield → subfield (or leader / controlfield) is allowed. No DTD, processing
// instructions, XInclude, CDATA, schema loads, entity declarations or remote I/O.
function readRecord(bytes: Uint8Array) {
  if (!bytes.byteLength || bytes.byteLength > maxBytes) return invalid();
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(xml)) return invalid();
  let offset = 0;
  let nodes = 0;
  function take(pattern: RegExp) {
    pattern.lastIndex = offset;
    const match = pattern.exec(xml);
    if (match) offset = pattern.lastIndex;
    return match;
  }
  const spaces = () => take(/[\x20\t\r\n]+/y);
  const name = () => take(/[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?/y)?.[0] ?? invalid();

  function read(allowed: string[], parent: Map<string, string>): Element {
    if (!take(/</y) || ++nodes > 20_000) return invalid();
    const qualified = name();
    const [first, second] = qualified.split(':');
    const local = second ?? first;
    if (!local || !allowed.includes(local)) return invalid();
    const attributes = new Map<string, string>();
    const namespaces = new Map(parent);
    while (spaces() && !take(/(?=\/?>)/y)) {
      const key = name();
      if (attributes.has(key) || attributes.size >= 20) return invalid();
      spaces();
      if (!take(/=/y)) return invalid();
      spaces();
      const quoted = take(/"[^"<]*"|'[^'<]*'/y)?.[0];
      if (!quoted) return invalid();
      const value = decode(quoted.slice(1, -1));
      if (key === 'xmlns' || key.startsWith('xmlns:')) {
        const prefix = key === 'xmlns' ? '' : key.slice(6);
        if (prefix === 'xmlns' || prefix === 'xml' || !value) return invalid();
        namespaces.set(prefix, value);
      }
      attributes.set(key, value);
    }
    if (namespaces.get(second ? first ?? '' : '') !== namespace) return invalid();
    for (const key of attributes.keys()) {
      if (key.includes(':') && !key.startsWith('xmlns:') &&
          !(key === 'xsi:schemaLocation' && namespaces.get('xsi') === 'http://www.w3.org/2001/XMLSchema-instance')) return invalid();
    }
    if ((local === 'datafield' || local === 'controlfield') && !/^\d{3}$/.test(attributes.get('tag') ?? '')) return invalid();
    if (local === 'subfield' && !/^[\x21-\x7e]$/.test(attributes.get('code') ?? '')) return invalid();
    const node: Element = { name: local, attributes, children: [], text: '' };
    if (take(/\/>/y)) return node;
    if (!take(/>/y)) return invalid();
    const children = local === 'collection' ? ['record']
      : local === 'record' ? ['leader', 'controlfield', 'datafield']
        : local === 'datafield' ? ['subfield'] : [];
    while (offset < xml.length) {
      if (take(/<\//y)) {
        if (name() !== qualified) return invalid();
        spaces();
        if (!take(/>/y)) return invalid();
        return node;
      }
      const raw = take(/[^<]+/y)?.[0];
      if (raw) {
        if (raw.includes(']]>') || (children.length && !xmlSpace.test(raw))) return invalid();
        if (!children.length) node.text = decode(raw);
      } else {
        node.children.push(read(children, namespaces));
      }
    }
    return invalid();
  }

  if (take(/<\?xml/y)) {
    if (!spaces() || !take(/version[ \t\r\n]*=[ \t\r\n]*(?:"1\.0"|'1\.0')/y)) return invalid();
    let separator = spaces();
    if (separator && take(/encoding[ \t\r\n]*=[ \t\r\n]*(?:"[Uu][Tt][Ff]-8"|'[Uu][Tt][Ff]-8')/y)) separator = spaces();
    if (separator && take(/standalone[ \t\r\n]*=[ \t\r\n]*(?:"(?:yes|no)"|'(?:yes|no)')/y)) spaces();
    if (!take(/\?>/y)) return invalid();
  }
  spaces();
  const root = read(['record', 'collection'], new Map());
  spaces();
  if (offset !== xml.length) return invalid();
  if (root.name === 'record') return root;
  if (root.children.length !== 1 || !root.children[0]) return invalid();
  return root.children[0];
}

const distinct = <T>(items: T[]) => [...new Set(items)];
const clean = (s: string) => s.normalize('NFC').replace(/\s+/gu, ' ').trim().replace(/(?<![ ,;:/])[ ,;:/]+$/u, '');
const values = (field: Element, code: string) =>
  field.children.filter(sub => sub.attributes.get('code') === code).map(sub => clean(sub.text)).filter(Boolean);
const role = (s: string) => s.toLowerCase().replace(/\.$/, '').replace(/^https?:\/\/id\.loc\.gov\/vocabulary\/relators\//, '');

export function parseMarc(bytes: Uint8Array, biblioId: string) {
  if (typeof biblioId !== 'string' || !/^[1-9]\d{0,15}$/.test(biblioId)) throw new Error('INVALID_BIBLIO_ID');
  const fields = readRecord(bytes).children;
  const rows = (tag: string) => fields.filter(field => field.name === 'datafield' && field.attributes.get('tag') === tag);
  const control = (tag: string) => fields.find(f => f.name === 'controlfield' && f.attributes.get('tag') === tag)?.text;
  const all = (tag: string, code = 'a') => rows(tag).flatMap(row => values(row, code));
  const first = (tag: string, code = 'a') => all(tag, code)[0] ?? null;
  const warnings = new Set<string>();
  const ids = distinct(rows('999').flatMap(row => row.children
    .filter(sub => sub.attributes.get('code') === 'c').map(sub => sub.text.trim()).filter(Boolean)));
  if (ids.some(id => id !== biblioId)) throw new Error('MARC_ID_MISMATCH');
  if (!ids.length) warnings.add('missing_999c');
  const note = first('502') ?? '';
  if (!/\b(?:tesis|thesis)\b/i.test(note)) throw new Error('NOT_A_THESIS');

  const authors: string[] = [];
  const tutors: string[] = [];
  const pending: string[] = [];
  for (const person of [...rows('100'), ...rows('700')]) {
    const names = values(person, 'a');
    const roles = [...values(person, 'e'), ...values(person, '4')].map(role);
    const isAuthor = roles.some(r => ['tesista', 'autor', 'autora', 'aut', 'author'].includes(r));
    const isTutor = roles.some(r => ['tutor', 'tutora', 'ths', 'asesor', 'asesora', 'director de tesis'].includes(r));
    if (isTutor && isAuthor) {
      pending.push(...names);
      warnings.add('role_conflict');
    } else if (isTutor) tutors.push(...names);
    else if (isAuthor || person.attributes.get('tag') === '100') authors.push(...names);
    else if (!roles.length && names.length) {
      pending.push(...names);
      warnings.add('role_missing_700');
    }
  }
  const title = [first('245'), first('245', 'b')].filter(Boolean).join(': ') || null;
  const years = distinct([...all('264', 'c'), ...all('260', 'c'), ...all('502', 'd')]
    .map(value => Number(value.match(/\b(?:1\d{3}|20\d{2}|2100)\b/)?.[0])).filter(Number.isInteger));
  if (years.length > 1) warnings.add('year_conflict');
  const year = years[0] ?? null;
  const institutions = distinct(all('502', 'c'));
  const candidates = distinct(all('710'));
  const candidate = candidates.length === 1 ? candidates[0] : undefined;
  const container = institutions[0] ?? (candidate && note.toLowerCase().includes(candidate.toLowerCase()) ? candidate : null);
  if (institutions.length > 1) warnings.add('institution_conflict');
  if (!first('100') || !authors.length || !first('245') || !year || !container) warnings.add('core_missing');

  let calls = distinct(all('952', 'o'));
  if (!calls.length) {
    calls = distinct(rows('099').map(field => {
      const parts = ['k', 'a', 'b'].map(code => distinct(values(field, code)));
      if (parts.some(options => options.length > 1)) warnings.add('multiple_call_numbers');
      return parts.flat().join(' ');
    }).filter(Boolean));
  }
  if (calls.length > 1) warnings.add('multiple_call_numbers');
  const callNumber = warnings.has('multiple_call_numbers') ? null : calls[0] ?? null;
  const languages = distinct([...all('041'), control('008')?.slice(35, 38) ?? '']
    .map(value => value.toLowerCase()).filter(value => /^[a-z]{3}$/.test(value)));
  if (languages.length > 1) warnings.add('language_conflict');

  const doi = rows('024').filter(field => field.children.some(sub =>
    sub.attributes.get('code') === '2' && sub.text.trim().toLowerCase() === 'doi'))
    .flatMap(field => values(field, 'a'))[0]?.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase() ?? null;
  const record: BibRecord = {
    authors: distinct(authors), title, year, container, volume: null, pages: null, doi, isbn: first('020'),
  };
  const degree = first('502', 'b')?.replace(/--$/, '').trim().replace(/^\((.*)\)$/, '$1') || null;
  return {
    kind: 'thesis' as const, record, callNumber, warnings: [...warnings],
    biblioId, sourceId: ids[0] ?? null, controlNumber: control('001')?.trim() || null,
    degree, tutors: distinct(tutors), pending: distinct(pending), language: languages[0] ?? null,
    extent: first('300'), linkCount: all('856', 'u').length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}
