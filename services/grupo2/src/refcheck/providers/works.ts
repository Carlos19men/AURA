import { fold, type BibRecord } from '../analysis/parse.js';

/** Public metadata of one work. Lists keep every variant the provider gives, because authors cite any of them. */
export interface Work {
  id: string;
  url: string;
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
/** Titles arrive with markup such as <i> and escaped characters. */
export const plain = (value: unknown) => typeof value === 'string'
  ? value.replace(/<\/?[a-z][^<>]*>/gi, '').replace(/&(\w+);/g, (all, name: string) => entities[name] ?? all).replace(/\s+/g, ' ').trim() || null
  : null;
export const isYear = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1000 && Number(value) <= 2100;

/** "Charles R.", "C.R." and "CR" all become "C. R.", as both APA and IEEE write them. */
function initials(given: string) {
  const names = given.split(/[\s.\-‐]+/u).filter(Boolean);
  return names.flatMap(name => name.match(/^\p{Lu}{2,3}$/u) ? name.match(/./gu)! : name.match(/^./u)!).map(letter => letter.toUpperCase() + '.').join(' ');
}
export const cite = (family: string, given: string) => given.trim() ? `${family}, ${initials(given)}` : family;

/** The written reference tells where a compound surname starts in "Gabriel García Márquez". */
function author(value: Author, written: string[]) {
  if ('family' in value) return cite(value.family, value.given);
  const words = value.name.split(/\s+/);
  const surnames = written.map(name => fold(name.split(',')[0] ?? ''));
  for (let start = 0; start < words.length; start++) {
    if (surnames.includes(fold(words.slice(start).join(' ')))) return cite(words.slice(start).join(' '), words.slice(0, start).join(' '));
  }
  return cite(words.at(-1)!, words.slice(0, -1).join(' '));
}

/** ISBN-10 and ISBN-13 name the same book. The check digit is left out. */
const isbnCore = (isbn: string) => isbn.length === 13 ? isbn.slice(3, 12) : isbn.slice(0, 9);

/** One record per title. Where the provider gives several valid values, the written one is not a discrepancy. */
export function records(work: Work, written: BibRecord): BibRecord[] {
  const isbn = work.isbns.find(value => written.isbn && isbnCore(value) === isbnCore(written.isbn));
  const common = {
    authors: work.authors.map(value => author(value, written.authors)),
    year: work.years.find(year => year === written.year) ?? work.years[0] ?? null,
    container: work.container, volume: work.volume, pages: work.pages, doi: work.doi,
    isbn: isbn ? written.isbn : work.isbns[0] ?? null,
  };
  return work.titles.map(title => ({ ...common, title }));
}
