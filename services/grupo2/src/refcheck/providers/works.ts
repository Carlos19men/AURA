import { fold, type BibRecord } from '../analysis/parse.js';

/** Public metadata of one work. Lists keep every variant the provider gives, because authors cite any of them. */
export interface Work {
  id: string;
  url: string | null;
  titles: string[];
  authors: Author[];
  years: number[];
  container: string | null;
  volume: string | null;
  pages: string | null;
  doi: string | null;
  isbns: string[];
}
/** `name` is a full name in reading order, where the surname is not marked. An organization only has `family`. */
export type Author = { family: string; given: string } | { name: string };

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** PostgreSQL rejects a NUL or half of a surrogate pair. */
export const printable = (value: string) => value.replace(/[\p{Cc}\p{Cs}]/gu, ' ').trim();
/** Titles arrive with markup such as <i> and escaped characters. */
export const plain = (value: unknown) => typeof value === 'string'
  ? printable(value).replace(/<\/?[a-z][^<>]*>/gi, '').replace(/&(\w+);/g, (all, name: string) => entities[name] ?? all).replace(/\s+/g, ' ').trim() || null
  : null;
/** Absent or null is allowed, because a registered work can lack any of them. Another shape read as absent would show a false discrepancy. */
export function text(value: unknown) {
  if (value !== undefined && value !== null && typeof value !== 'string') throw new SyntaxError('Unexpected answer');
  return plain(value);
}
export function texts(value: unknown) {
  if (value !== undefined && value !== null && !Array.isArray(value)) throw new SyntaxError('Unexpected answer');
  return (value ?? []).map(text).filter(item => item !== null);
}
export const isYear = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1000 && Number(value) <= 2100;

// Optional chaining alone would silently accept an array or scalar as a missing object.
export function objectField<T>(value: T): T {
  if (value !== undefined && value !== null && (typeof value !== 'object' || Array.isArray(value))) throw new SyntaxError('Unexpected answer');
  return value;
}

export function providerYear(value: unknown): number[] {
  if (value === undefined || value === null) return [];
  if (!Number.isInteger(value)) throw new SyntaxError('Unexpected answer');
  return [value].filter(isYear);
}

/** "C.R." and "CR" are two names, and "Charles R." too. */
const names = (given: string) => given.split(/[\s.\-‐]+/u).filter(Boolean)
  .flatMap(name => name.match(/^\p{Lu}{2,3}$/u) ? name.match(/./gu)! : [name]);
/** As both APA and IEEE write them. */
const initials = (given: string) => names(given).map(name => name.match(/^./u)![0].toUpperCase() + '.').join(' ');
export const cite = (family: string, given: string) => given.trim() ? `${family}, ${initials(given)}` : family;

/** "Vega, A.", "Vega, A. M." and "Vega, Ana María" can be the same person. "Vega, Andrés" cannot be "Vega, Ana". */
function samePerson(written: string, family: string, given: string) {
  const [surname = '', ...rest] = written.split(',');
  if (fold(surname) !== fold(family) || /\bet al\b/i.test(written)) return false;
  const [a, b] = [names(rest.join(' ')).map(fold), names(given).map(fold)];
  return a.slice(0, b.length).every((name, i) => name === b[i] || (Math.min(name.length, b[i]!.length) === 1 && name[0] === b[i]![0]));
}

/**
 * The written form when it can be this person. It also tells where a compound surname starts in "Gabriel García Márquez".
 */
function author(value: Author, written: string[]) {
  if ('family' in value) return written.find(name => samePerson(name, value.family, value.given)) ?? cite(value.family, value.given);
  const words = value.name.split(/\s+/);
  for (let start = 0; start < words.length; start++) {
    const same = written.find(name => samePerson(name, words.slice(start).join(' '), words.slice(0, start).join(' ')));
    if (same) return same;
  }
  const surnames = written.map(name => fold(name.split(',')[0] ?? ''));
  for (let start = 0; start < words.length; start++) {
    if (surnames.includes(fold(words.slice(start).join(' ')))) return cite(words.slice(start).join(' '), words.slice(0, start).join(' '));
  }
  return cite(words.at(-1)!, words.slice(0, -1).join(' '));
}

/** A valid ISBN-10 names the same book as the ISBN-13 that starts with 978. There is none for 979. */
function isbn13(isbn: string) {
  if (!/^\d{9}[\dX]$/.test(isbn)) return isbn;
  const sum = Array.from(isbn, digit => digit === 'X' ? 10 : Number(digit)).reduce((total, digit, i) => total + (10 - i) * digit, 0);
  if (sum % 11) return isbn;
  const body = '978' + isbn.slice(0, 9);
  const check = Array.from(body, Number).reduce((total, digit, i) => total + digit * (i % 2 ? 3 : 1), 0);
  return body + (10 - check % 10) % 10;
}

/** One record per title. Where the provider gives several valid values, the written one is not a discrepancy. */
export function records(work: Work, written: BibRecord): BibRecord[] {
  const isbn = work.isbns.find(value => written.isbn && isbn13(value) === isbn13(written.isbn));
  const common = {
    authors: work.authors.map(value => author(value, written.authors)),
    year: work.years.find(year => year === written.year) ?? work.years[0] ?? null,
    container: work.container, volume: work.volume, pages: work.pages, doi: work.doi,
    isbn: isbn ? written.isbn : work.isbns[0] ?? null,
  };
  return work.titles.map(title => ({ ...common, title }));
}
