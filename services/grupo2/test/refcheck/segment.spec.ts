import { describe, expect, it } from 'vitest';
import { JobFailure } from '../../src/operations/model.js';
import { segment } from '../../src/refcheck/intake/segment.js';

const failure = (text: string) => {
  try {
    segment(text);
  } catch (error) {
    return error instanceof JobFailure ? error.code : error;
  }
  return null;
};
const list = (length: number) => Array.from({ length }, (_, i) => `Autor, A. (2020). Obra ${i + 1}.`).join('\n');

describe('segment', () => {
  it('takes one entry per paragraph, in order, without the heading', () => {
    expect(segment('Referencias:\r\n\r\n  Pérez, J. (2020). Redes.  \r\nDíaz, M. (s. f.). Datos.\n\n10.1000/xyz artículo')).toEqual([
      'Pérez, J. (2020). Redes.',
      'Díaz, M. (s. f.). Datos.',
      '10.1000/xyz artículo',
    ]);
  });

  it('keeps an entry it does not recognize when the list has recognizable ones', () => {
    expect(segment('Pérez, J. (2020). Redes.\nManual interno de la escuela')).toHaveLength(2);
  });

  it.each(['Referencias', 'hola, ¿me ayudas con esto?', '2020\n2021', '---'])('fails without recognizable entries: %j', (text) => {
    expect(failure(text)).toBe('NO_PARSEABLE_REFERENCES');
  });

  it('accepts 300 entries and rejects 301', () => {
    expect(segment(list(300))).toHaveLength(300);
    expect(failure(list(301))).toBe('TOO_MANY_REFERENCES');
  });
});
