import { describe, expect, it } from 'vitest';
import { defaultFormat, withStorage, withType } from './formats';
import { bytesPerPixel, chromaLineBytes, chromaPlanes, lineBytes, neededBytes, ordersFor } from './layout';
import type { RawFormat, SampleType } from './types';

const formatOf = (width: number, height: number, patch: Partial<RawFormat> = {}): RawFormat => ({
  ...defaultFormat(),
  width,
  height,
  ...patch,
});

describe('bytesPerPixel', () => {
  it('counts one byte per mono sample', () => {
    expect(bytesPerPixel(formatOf(0, 0))).toEqual([1, 1]);
  });

  it('counts two bytes per 16-bit container sample', () => {
    expect(bytesPerPixel(withStorage(formatOf(0, 0), { kind: 'short', byteOrder: 'le' }))).toEqual([2, 1]);
  });

  it('counts the packed groups as exact fractions', () => {
    expect(bytesPerPixel(withStorage(formatOf(0, 0), { kind: 'packed', bits: 10 }))).toEqual([5, 4]);
    expect(bytesPerPixel(withStorage(formatOf(0, 0), { kind: 'packed', bits: 12 }))).toEqual([3, 2]);
    expect(bytesPerPixel(withStorage(formatOf(0, 0), { kind: 'packed', bits: 14 }))).toEqual([7, 4]);
  });

  it('follows the YUV subsampling', () => {
    expect(bytesPerPixel(withType(formatOf(0, 0), 'yuv444'))).toEqual([3, 1]);
    expect(bytesPerPixel(withType(formatOf(0, 0), 'yuv422'))).toEqual([2, 1]);
    expect(bytesPerPixel(withType(formatOf(0, 0), 'yuv420'))).toEqual([3, 2]);
  });
});

describe('lineBytes', () => {
  it('pads a mono line to the alignment', () => {
    const format = withStorage(formatOf(5, 4), { kind: 'short', byteOrder: 'le' });
    expect(lineBytes(format)).toBe(10);
    expect(lineBytes({ ...format, lineAlign: 16 })).toBe(16);
    expect(lineBytes({ ...format, lineAlign: 64 })).toBe(64);
  });

  it('pads a YUV luma line to the alignment', () => {
    expect(lineBytes({ ...withType(formatOf(101, 4), 'yuv420'), lineAlign: 64 })).toBe(128);
  });
});

describe('chroma layout', () => {
  it('gives semi-planar 4:2:0 twice the samples per line', () => {
    const planar = withType(formatOf(16, 16), 'yuv420');
    const semi = { ...planar, yuv: { ...planar.yuv, order: 'NV12' as const } };
    expect(chromaLineBytes(planar)).toBe(8);
    expect(chromaLineBytes(semi)).toBe(16);
  });

  it('reuses the luma line for other layouts', () => {
    expect(chromaLineBytes(withType(formatOf(6, 4), 'yuv422'))).toBe(lineBytes(withType(formatOf(6, 4), 'yuv422')));
  });

  it('stores planar 4:2:0 chroma in two planes and semi-planar in one', () => {
    const planar = withType(formatOf(16, 16), 'yuv420');
    expect(chromaPlanes(planar)).toBe(2);
    expect(chromaPlanes({ ...planar, yuv: { ...planar.yuv, order: 'YV12' } })).toBe(2);
    expect(chromaPlanes({ ...planar, yuv: { ...planar.yuv, order: 'NV12' } })).toBe(1);
    expect(chromaPlanes({ ...planar, yuv: { ...planar.yuv, order: 'NV21' } })).toBe(1);
  });
});

describe('neededBytes', () => {
  it('needs width times height bytes for an 8-bit mono image', () => {
    expect(neededBytes(formatOf(512, 512))).toBe(512 * 512);
  });

  it('accounts for both chroma planes of planar 4:2:0', () => {
    // 16×16 luma plus two 8×8 chroma planes.
    expect(neededBytes(withType(formatOf(16, 16), 'yuv420'))).toBe(256 + 2 * 64);
  });

  it('accounts for the interleaved chroma plane of semi-planar 4:2:0', () => {
    expect(neededBytes({ ...withType(formatOf(16, 16), 'yuv420'), yuv: { ...defaultFormat().yuv, order: 'NV12' } }))
      .toBe(256 + 128);
  });

  it('is unknown until both sides are set', () => {
    expect(neededBytes(formatOf(0, 16))).toBeNull();
    expect(neededBytes(formatOf(16, 0))).toBeNull();
    expect(neededBytes(formatOf(16.5, 16))).toBeNull();
  });
});

describe('ordersFor', () => {
  it('offers the byte orders each layout can have', () => {
    expect(ordersFor('yuv444')).toEqual(['YUV', 'YVU', 'UYV', 'VUY']);
    expect(ordersFor('yuv422')).toEqual(['YUYV', 'UYVY', 'YVYU', 'VYUY']);
    expect(ordersFor('yuv420')).toEqual(['I420', 'YV12', 'NV12', 'NV21']);
    expect(ordersFor('mono' as SampleType)).toEqual([]);
  });
});
