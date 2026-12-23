import { describe, expect, it } from 'vitest';
import { isBrowserCrossSiteMutation } from '../src/lib/csrf';

function req(method: string, headers: Record<string, string> = {}): Request {
  return new Request('http://127.0.0.1:4321/api/write', { method, headers });
}

describe('isBrowserCrossSiteMutation', () => {
  it('allows same-origin browser mutations', () => {
    expect(
      isBrowserCrossSiteMutation(
        req('POST', {
          'sec-fetch-site': 'same-origin',
          origin: 'http://127.0.0.1:4321',
          host: '127.0.0.1:4321',
        }),
      ),
    ).toBe(false);
  });

  it('rejects cross-site fetch metadata', () => {
    expect(isBrowserCrossSiteMutation(req('POST', { 'sec-fetch-site': 'cross-site' }))).toBe(true);
    expect(isBrowserCrossSiteMutation(req('POST', { 'sec-fetch-site': 'same-site' }))).toBe(true);
  });

  it('rejects mismatched or null Origin on mutations', () => {
    expect(
      isBrowserCrossSiteMutation(
        req('POST', { origin: 'https://evil.example', host: '127.0.0.1:4321' }),
      ),
    ).toBe(true);
    expect(isBrowserCrossSiteMutation(req('POST', { origin: 'null', host: '127.0.0.1:4321' }))).toBe(
      true,
    );
  });

  it('does not reject server-side clients without browser headers', () => {
    expect(isBrowserCrossSiteMutation(req('POST'))).toBe(false);
  });

  it('never rejects reads', () => {
    expect(isBrowserCrossSiteMutation(req('GET', { 'sec-fetch-site': 'cross-site' }))).toBe(false);
  });
});
