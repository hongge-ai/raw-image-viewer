import { describe, expect, it } from 'vitest';
import { withVersion } from './uri';

describe('withVersion', () => {
  it('adds the version to a plain URI', () => {
    expect(withVersion('https://host/dir/frame.raw', 3)).toBe('https://host/dir/frame.raw?v=3');
  });

  it('starts at version zero', () => {
    expect(withVersion('https://host/frame.raw')).toBe('https://host/frame.raw?v=0');
  });

  it('keeps a query the URI already has', () => {
    expect(withVersion('https://host/frame.raw?x=1', 2)).toBe('https://host/frame.raw?x=1&v=2');
  });

  it('gives a different URI for every version', () => {
    const uris = [0, 1, 2, 3].map(version => withVersion('https://host/frame.raw', version));
    expect(new Set(uris).size).toBe(uris.length);
  });
});
