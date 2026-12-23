import vm from 'node:vm';
import { tokenizeContentStream } from './pdf-stream-tokenizer.js';

/** Aborts a synchronous infinite loop, which a Vitest timeout cannot do. */
const TIME_LIMIT_MS = 500;

describe('tokenizeContentStream', () => {
  it.each(['>', ')', ']', '{', '}', '>>'])(
    'should skip the delimiter when a stray %s appears in the stream',
    (stray) => {
      const tokens = vm.runInNewContext(
        'tokenize(stream)',
        { tokenize: tokenizeContentStream, stream: `(Ok) Tj E${stray} ET` },
        { timeout: TIME_LIMIT_MS },
      );

      expect(tokens).toEqual([
        { type: 'string', value: 'Ok' },
        { type: 'operator', value: 'Tj' },
        { type: 'operator', value: 'E' },
        { type: 'operator', value: 'ET' },
      ]);
    },
  );
});
