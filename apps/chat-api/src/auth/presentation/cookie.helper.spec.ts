import { describe, expect, it } from 'vitest';
import { parseCookieHeader } from './cookie.helper.js';

describe('parseCookieHeader', () => {
  it('should return an empty object when the header is missing or empty', () => {
    expect(parseCookieHeader(undefined)).toEqual({});
    expect(parseCookieHeader('')).toEqual({});
  });

  it('should parse valid cookies and ignore empty names or segments without =', () => {
    expect(parseCookieHeader('session=abc%20123; malformed; =value; theme=dark')).toEqual({
      session: 'abc 123',
      theme: 'dark',
    });
  });

  it('should skip cookies with malformed percent-encoding instead of throwing', () => {
    expect(parseCookieHeader('bad=%E0%A4%A; good=ok')).toEqual({
      good: 'ok',
    });
  });
});
