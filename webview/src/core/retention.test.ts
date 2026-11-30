import { describe, expect, it } from 'vitest';
import { entriesToRelease } from './retention';

describe('entriesToRelease', () => {
  it('keeps everything while it fits', () => {
    expect(entriesToRelease(['a', 'b'], ['b', 'a'], ['a'], 3)).toEqual([]);
  });

  it('releases the oldest entries past the keep budget', () => {
    const loaded = ['a', 'b', 'c', 'd', 'e'];
    expect(entriesToRelease(loaded, ['e', 'd', 'c', 'b', 'a'], ['e'], 2)).toEqual(['a', 'b']);
  });

  it('keeps the entries on screen even when they are the oldest', () => {
    expect(entriesToRelease(['a', 'b', 'c'], ['c', 'b', 'a'], ['a'], 1)).toEqual(['b']);
  });

  it('does not spend the budget on pinned entries', () => {
    expect(entriesToRelease(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd'], ['a', 'b'], 2)).toEqual([]);
  });

  it('keeps only the pinned entries when nothing may be cached', () => {
    expect(entriesToRelease(['a', 'b', 'c'], ['c', 'b', 'a'], ['a'], 0)).toEqual(['b', 'c']);
  });

  it('never releases an entry that holds no bytes', () => {
    expect(entriesToRelease([], ['a', 'b'], ['a'], 3)).toEqual([]);
  });
});
