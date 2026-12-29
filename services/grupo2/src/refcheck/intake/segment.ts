import { JobFailure } from '../../operations/model.js';

const MAX_REFERENCES = 300;
const HEADING = /^(lista de )?(referencias( bibliogr[aá]ficas)?|bibliograf[ií]a|references|bibliography)\s*:?$/i;
// Provisional until RC-02: a year, "s. f." / "n. d." or a DOI.
const EVIDENCE = /\b(1[5-9]|20)\d{2}[a-z]?\b|\b[sn]\.\s?[fd]\.|\b10\.\d{4,9}\//i;

const isRecognizable = (entry: string) => /\p{L}/u.test(entry) && EVIDENCE.test(entry);

/**
 * Splits a pasted list, which the contract defines as one reference per paragraph. Entries that are not recognized
 * stay in the list so that the student sees them in the report.
 */
export function segment(text: string): string[] {
  const entries = text
    .split(/[\r\n\u2028\u2029]+/)
    .map((line) => line.trim())
    .filter((line) => line && !HEADING.test(line));
  if (!entries.some(isRecognizable)) throw new JobFailure('NO_PARSEABLE_REFERENCES');
  if (entries.length > MAX_REFERENCES) throw new JobFailure('TOO_MANY_REFERENCES');
  return entries;
}
