import { describe, expect, it } from 'vitest';
import { changedEntries } from './reload';

const entries = [
  { name: 'a.raw', size: 100 },
  { name: 'b.raw', size: 200 },
  { name: 'c.raw', size: 300 },
];

describe('changedEntries', () => {
  it('reports nothing when no event matches', () => {
    expect(changedEntries(entries, [])).toEqual([]);
    expect(changedEntries(entries, [{ name: 'z.raw', size: 1 }])).toEqual([]);
  });

  it('reports the entry and its current size', () => {
    expect(changedEntries(entries, [{ name: 'b.raw', size: 250 }])).toEqual([{ index: 1, size: 250 }]);
  });

  it('reports every match in list order, not event order', () => {
    const changes = [{ name: 'c.raw', size: 1 }, { name: 'a.raw', size: 2 }];
    expect(changedEntries(entries, changes)).toEqual([{ index: 0, size: 2 }, { index: 2, size: 1 }]);
  });

  it('collapses a burst of events for one file to the latest size', () => {
    const changes = [{ name: 'a.raw', size: 1 }, { name: 'a.raw', size: 2 }, { name: 'a.raw', size: 3 }];
    expect(changedEntries(entries, changes)).toEqual([{ index: 0, size: 3 }]);
  });

  it('ignores files the list does not hold', () => {
    const changes = [{ name: 'a.raw', size: 9 }, { name: 'other.raw', size: 9 }];
    expect(changedEntries(entries, changes)).toEqual([{ index: 0, size: 9 }]);
  });

  it('works on an empty list', () => {
    expect(changedEntries([], [{ name: 'a.raw', size: 1 }])).toEqual([]);
  });
});
