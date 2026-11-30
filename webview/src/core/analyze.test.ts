import { describe, expect, it } from 'vitest';
import { autoWhiteBalance, levelsFor, pixelStats, sampledStats } from './analyze';
import { defaultFormat, withStorage } from './formats';
import type { RawFormat } from './types';

const formatOf = (patch: Partial<RawFormat> = {}): RawFormat => ({ ...defaultFormat(), width: 8, height: 8, ...patch });

describe('pixelStats', () => {
  it('reports the range of the samples', () => {
    expect(pixelStats([3, 250, 0, 17])).toEqual({ min: 0, max: 250, trailingZeros: 0 });
  });

  it('counts the bits that are zero in every sample', () => {
    // 0x20 and 0x60 both end in five zero bits.
    expect(pixelStats([0x20, 0x60]).trailingZeros).toBe(5);
    expect(pixelStats([0x60]).trailingZeros).toBe(5);
    expect(pixelStats([1]).trailingZeros).toBe(0);
  });

  it('reports 32 trailing zeros for an all-zero buffer', () => {
    expect(pixelStats([0, 0, 0])).toEqual({ min: 0, max: 0, trailingZeros: 32 });
  });

  it('reports the same statistics over a subsample', () => {
    const width = 64;
    const height = 64;
    const read = (x: number, y: number) => ((x * 31 + y * 17) % 1024) << 2;

    const sampled = sampledStats(read, width, height);

    expect(sampled.min % 4).toBe(0);
    expect(sampled.max).toBeLessThanOrEqual(1023 * 4);
    expect(sampled.trailingZeros).toBeGreaterThanOrEqual(2);
  });
});

describe('levelsFor', () => {
  it('uses the whole byte for 8-bit data', () => {
    expect(levelsFor(formatOf(), null, 255)).toMatchObject({ black: 0, white: 255 });
  });

  it('follows the packing depth', () => {
    const packed = withStorage(formatOf(), { kind: 'packed', bits: 10 });
    expect(levelsFor(packed, null, 1023)).toMatchObject({ black: 0, white: 1023 });
  });

  it('honours an explicit least-significant placement', () => {
    const format = withStorage(formatOf({ bits: 10, align: 'lsb' }), { kind: 'short', byteOrder: 'le' });
    expect(levelsFor(format, null, 65535)).toMatchObject({ black: 0, white: 1023 });
  });

  it('honours an explicit most-significant placement', () => {
    const format = withStorage(formatOf({ bits: 10, align: 'msb' }), { kind: 'short', byteOrder: 'le' });
    expect(levelsFor(format, null, 65535)).toMatchObject({ black: 0, white: 1023 << 6 });
  });

  it('detects a left-aligned image from the zeros in every sample', () => {
    const format = withStorage(formatOf({ bits: 10, align: 'auto' }), { kind: 'short', byteOrder: 'le' });
    const stats = pixelStats([0x0100, 0xffc0]);

    const levels = levelsFor(format, stats, 65535);

    expect(levels.white).toBe(1023 << 6);
    expect(levels.note[0]).toMatchObject({ key: 'levels.shifted', params: { bits: 10, shift: 6 } });
  });

  it('detects a right-aligned image from its largest sample', () => {
    const format = withStorage(formatOf({ bits: 10, align: 'auto' }), { kind: 'short', byteOrder: 'le' });
    const stats = pixelStats([0x0004, 0x03ff]);

    const levels = levelsFor(format, stats, 65535);

    expect(levels.white).toBe(1023);
    expect(levels.note[0]).toMatchObject({ key: 'levels.detected', params: { bits: 10 } });
  });

  it('falls back to the whole container for an empty image', () => {
    const format = withStorage(formatOf(), { kind: 'short', byteOrder: 'le' });

    expect(levelsFor(format, pixelStats([0, 0]), 65535)).toMatchObject({ black: 0, white: 65535 });
  });
});

describe('autoWhiteBalance', () => {
  /** One value per CFA site, so the gains come out exactly. */
  const readFor = (sites: [number, number, number, number]) => (x: number, y: number) => sites[((y & 1) << 1) | (x & 1)];

  it('scales red and blue to the green average', () => {
    // RGGB: site 0 is red, sites 1 and 2 are green, site 3 is blue.
    expect(autoWhiteBalance(readFor([100, 200, 200, 50]), 8, 8, 'RGGB')).toEqual([2, 1, 4]);
  });

  it('reads the phase from the CFA name', () => {
    // BGGR: red sits at site 3 and blue at site 0.
    expect(autoWhiteBalance(readFor([50, 200, 200, 100]), 8, 8, 'BGGR')).toEqual([2, 1, 4]);
  });

  it('leaves a colour alone when it has no samples', () => {
    expect(autoWhiteBalance(readFor([0, 200, 200, 50]), 8, 8, 'RGGB')[0]).toBe(1);
  });

  it('keeps the gains within the clamp', () => {
    const [red] = autoWhiteBalance(readFor([1, 200, 200, 1]), 8, 8, 'RGGB');
    expect(red).toBeLessThanOrEqual(10);
    expect(red).toBeGreaterThanOrEqual(0.1);
  });
});
