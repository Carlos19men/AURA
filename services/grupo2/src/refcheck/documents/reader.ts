import { JobFailure } from '../../operations/model.js';
import { ProblemException } from '../../shared/problem.js';
import type { DocumentCustodian } from '../retention/custodian.js';

export interface Selection {
  kind: 'google_docs';
  connectionId: string;
  externalDocumentId: string;
}

export interface DocumentReader {
  authorize(owner: string, file: Selection): void | Promise<void>;
  read(owner: string, file: Selection): string | Promise<string>;
}

export const DOCUMENT_READER = Symbol('DOCUMENT_READER');

const DEMO_OWNER = 'student-a';

// A fixed grant over one synthetic document. There is no URL or token input.
export class LocalDocuments implements DocumentReader, DocumentCustodian {
  private revoked = false;

  authorize(owner: string, file: Selection) {
    if (this.revoked || owner !== DEMO_OWNER || file.connectionId !== 'demo-local' || file.externalDocumentId !== 'demo-ieee') {
      throw new ProblemException('EXTERNAL_AUTHORIZATION_REQUIRED');
    }
  }

  revoke() { this.revoked = true; }

  revokeAll(owner: string) {
    if (owner === DEMO_OWNER) this.revoke();
    return Promise.resolve();
  }

  read(owner: string, file: Selection) {
    this.authorize(owner, file);
    return [
      'Texto de demostración [1], [3], [3].', 'Referencias',
      '[1] A. Vega, “Redes del Orinoco”, Datos, vol. 4, pp. 10–18, 2022. doi:10.9999/red.',
      '[2] B. Paz, “Mapas de Caracas”, 2020. doi:10.9999/map.',
    ].join('\n');
  }
}

export const referenceHeading = (line: string) =>
  /^(?:referencias(?: bibliogr[aá]ficas)?|bibliograf[ií]a|references|bibliography):?$/i.test(line.trim());

export function checkDocument(document: string, previous = 0) {
  if (typeof document !== 'string' || document.includes('\0')) throw new JobFailure('INVALID_OR_INSUFFICIENT_INPUT');
  let characters = previous;
  for (let index = 0; index < document.length; index++) {
    if ((document.codePointAt(index) ?? 0) > 0xffff) index++;
    if (++characters > 1_000_000) throw new JobFailure('DOCUMENT_TOO_LARGE');
  }
  return characters;
}

export function splitDocument(document: string) {
  checkDocument(document);
  const lines = document.split(/\r\n?|\n|\u2028|\u2029/);
  const heading = lines.findIndex(referenceHeading);
  if (heading < 0) throw new JobFailure('REFERENCES_SECTION_NOT_FOUND');
  const end = lines.findIndex((line, i) => i > heading && /^(?:anexos?|ap[eé]ndices?|appendix|appendices)\b/i.test(line.trim()));
  return {
    body: lines.slice(0, heading).join('\n'),
    bibliography: lines.slice(heading + 1, end < 0 ? undefined : end).join('\n'),
  };
}
