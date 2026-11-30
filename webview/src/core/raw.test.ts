import { describe, expect, it } from 'vitest';
import { AppError } from './errors';
import { defaultFormat, withStorage, withType } from './formats';
import { containerMax, slicePixels } from './raw';
import type { RawFormat } from './types';

const formatOf = (width: number, height: number, patch: Partial<RawFormat> = {}): RawFormat => ({
  ...defaultFormat(),
  width,
  height,
  ...patch,
});

const bytesOf = (...values: number[]) => new Uint8Array(values);

describe('containerMax', () => {
  it('follows the storage', () => {
    expect(containerMax(formatOf(1, 1))).toBe(255);
    expect(containerMax(withStorage(formatOf(1, 1), { kind: 'short', byteOrder: 'le' }))).toBe(65535);
    expect(containerMax(withStorage(formatOf(1, 1), { kind: 'packed', bits: 10 }))).toBe(1023);
    expect(containerMax(withStorage(formatOf(1, 1), { kind: 'packed', bits: 12 }))).toBe(4095);
  });

  it('stays at 8 bits for YUV data', () => {
    expect(containerMax(withType(formatOf(4, 4), 'yuv420'))).toBe(255);
  });
});

describe('slicePixels, mono', () => {
  it('skips the padding at the end of a line', () => {
    const format = formatOf(3, 1, { lineAlign: 4 });
    const pixels = slicePixels(bytesOf(10, 20, 30, 99), format);

    expect([0, 1, 2].map(x => pixels.sample(x, 0))).toEqual([10, 20, 30]);
  });

  it('reads both byte orders of the 16-bit container', () => {
    const row = bytesOf(0x12, 0x34, 0x00, 0x80, 0xff, 0xff);
    const little = slicePixels(row, withStorage(formatOf(3, 1), { kind: 'short', byteOrder: 'le' }));
    const big = slicePixels(row, withStorage(formatOf(3, 1), { kind: 'short', byteOrder: 'be' }));

    expect([0, 1, 2].map(x => little.sample(x, 0))).toEqual([0x3412, 0x8000, 0xffff]);
    expect([0, 1, 2].map(x => big.sample(x, 0))).toEqual([0x1234, 0x0080, 0xffff]);
  });

  it('exposes a flat view only for tight little-endian lines', () => {
    const tight = withStorage(formatOf(3, 1), { kind: 'short', byteOrder: 'le' });
    const padded = { ...tight, lineAlign: 8 };

    expect(slicePixels(bytesOf(1, 0, 2, 0, 3, 0), tight).flat).toBeInstanceOf(Uint16Array);
    expect(slicePixels(bytesOf(1, 0, 2, 0, 3, 0, 0, 0), padded).flat).toBeUndefined();
  });
});

describe('slicePixels, MIPI packing', () => {
  it('joins the high byte of each sample with its two low bits', () => {
    const format = withStorage(formatOf(4, 1), { kind: 'packed', bits: 10 });
    // Four high bytes, then the four low pairs packed from the least significant end.
    const pixels = slicePixels(bytesOf(0x01, 0x02, 0x03, 0x04, 0b11100100), format);

    expect([0, 1, 2, 3].map(x => pixels.sample(x, 0))).toEqual([4, 9, 14, 19]);
  });

  it('joins the high byte of each sample with its four low bits', () => {
    const format = withStorage(formatOf(2, 1), { kind: 'packed', bits: 12 });
    const pixels = slicePixels(bytesOf(0xab, 0xcd, 0x21), format);

    expect([0, 1].map(x => pixels.sample(x, 0))).toEqual([0xab1, 0xcd2]);
  });
});

describe('slicePixels, YUV', () => {
  it('reads luma and shared chroma from packed 4:2:2', () => {
    const format = withType(formatOf(4, 1), 'yuv422');
    // Y0 U0 Y1 V0 | Y2 U1 Y3 V1
    const pixels = slicePixels(bytesOf(10, 100, 20, 200, 30, 110, 40, 210), format);

    expect([0, 1, 2, 3].map(x => pixels.sample(x, 0))).toEqual([10, 20, 30, 40]);
    expect(pixels.chroma!(2, 0)).toEqual([110, 210]);
  });

  it('reads the byte orders of 4:4:4', () => {
    const yuv = withType(formatOf(2, 1), 'yuv444');
    const row = bytesOf(10, 100, 200, 20, 110, 210);

    expect(slicePixels(row, yuv).chroma!(1, 0)).toEqual([110, 210]);
    expect(slicePixels(row, { ...yuv, yuv: { ...yuv.yuv, order: 'YVU' } }).chroma!(1, 0)).toEqual([210, 110]);
  });

  it('reads the two chroma planes of I420', () => {
    const format = withType(formatOf(4, 4), 'yuv420');
    const bytes = new Uint8Array(24);
    for (let i = 0; i < 16; i++) bytes[i] = i;
    // The U plane follows the luma, the V plane follows that.
    bytes[19] = 77;
    bytes[23] = 88;

    const pixels = slicePixels(bytes, format);

    expect(pixels.sample(3, 3)).toBe(15);
    expect(pixels.chroma!(2, 2)).toEqual([77, 88]);
  });

  it('reads V before U in the interleaved plane of NV21', () => {
    const base = withType(formatOf(4, 4), 'yuv420');
    const format = { ...base, yuv: { ...base.yuv, order: 'NV21' as const } };
    const bytes = new Uint8Array(24);
    bytes[22] = 0xaa;
    bytes[23] = 0xbb;

    expect(slicePixels(bytes, format).chroma!(2, 2)).toEqual([0xbb, 0xaa]);
  });
});

describe('slicePixels errors', () => {
  it('refuses to read before the size is known', () => {
    expect(() => slicePixels(bytesOf(1, 2, 3), formatOf(0, 0))).toThrowError(AppError);
  });

  it('reports how much the file is short', () => {
    try {
      slicePixels(bytesOf(1, 2, 3), formatOf(4, 1));
      throw new Error('expected the read to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).key).toBe('error.notEnoughData');
      expect((error as AppError).params).toMatchObject({ actual: 3, needed: 4 });
    }
  });

  it('reads only the image out of a longer file', () => {
    const pixels = slicePixels(bytesOf(1, 2, 3, 4, 5, 6), formatOf(2, 1));

    expect(pixels.bytes.byteLength).toBe(2);
  });
});
