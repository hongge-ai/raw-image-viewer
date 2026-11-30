import { BIT_DEPTHS } from './types';
import type { Cfa, RawFormat } from './types';

export interface PixelStats {
  min: number;
  max: number;
  /** Bits that are zero in every sample; a left-aligned image has exactly its padding here. */
  trailingZeros: number;
}

export function pixelStats(data: ArrayLike<number>): PixelStats {
  let min = Infinity;
  let max = -Infinity;
  let or = 0;
  for (let i = 0; i < data.length; i++) {
    const value = data[i];
    if (value < min) min = value;
    if (value > max) max = value;
    or |= value;
  }
  return { min, max, trailingZeros: or ? 31 - Math.clz32(or & -or) : 32 };
}

/** The same statistics over a subsample, for layouts whose samples have to be decoded one by one. */
export function sampledStats(read: (x: number, y: number) => number, width: number, height: number): PixelStats {
  let min = Infinity;
  let max = -Infinity;
  let or = 0;
  // An odd stride visits every CFA site.
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 2.5e5))) | 1;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const value = read(x, y);
      if (value < min) min = value;
      if (value > max) max = value;
      or |= value;
    }
  }
  return { min, max, trailingZeros: or ? 31 - Math.clz32(or & -or) : 32 };
}

export interface Levels {
  black: number;
  white: number;
  note: string;
}

/** Where black and white sit in the stored values. `full` is the largest value the storage can hold. */
export function levelsFor(format: RawFormat, stats: PixelStats | null, full: number): Levels {
  const storage = format.storage;
  if (storage.kind === 'packed') return { black: 0, white: full, note: `MIPI RAW${storage.bits}，${storage.bits} 位原值` };
  if (storage.kind === 'byte') return { black: 0, white: 255, note: '8 位量程' };

  if (format.align === 'lsb') return { black: 0, white: (1 << format.bits) - 1, note: `${format.bits} 位靠右对齐` };
  if (format.align === 'msb') {
    return { black: 0, white: ((1 << format.bits) - 1) << (16 - format.bits), note: `${format.bits} 位靠左对齐` };
  }
  if (!stats || stats.max <= 0) return { black: 0, white: full, note: '数据全为 0' };

  const differs = (bits: number) => (bits === format.bits ? '' : `，与设置的 ${format.bits} 位不同`);
  const shift = Math.min(stats.trailingZeros, 8);
  if (shift > 0) {
    const bits = 16 - shift;
    return { black: 0, white: ((1 << bits) - 1) << shift, note: `数据按 ${bits} 位靠左对齐（低位补 ${shift} 个 0）${differs(bits)}` };
  }
  const bits = BIT_DEPTHS.find(depth => stats.max < (1 << depth)) ?? 16;
  return { black: 0, white: (1 << bits) - 1, note: `数据最大 ${stats.max}，按 ${bits} 位量程显示${differs(bits)}` };
}

/**
 * Gray-world gains: scale red and blue so all three CFA colours share the green average.
 * `black` is the stored value that counts as pure black.
 */
export function autoWhiteBalance(
  read: (x: number, y: number) => number, width: number, height: number, cfa: Cfa, black = 0,
): [number, number, number] {
  // CFA names list the tile row by row, so the letter's index is its site number.
  const redSite = cfa.indexOf('R');
  const blueSite = cfa.indexOf('B');
  // An odd stride makes consecutive samples land on all four sites of the tile.
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 1e6))) | 1;
  const sum = [0, 0, 0, 0];
  const count = [0, 0, 0, 0];
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const site = ((y & 1) << 1) | (x & 1);
      sum[site] += Math.max(0, read(x, y) - black);
      count[site]++;
    }
  }
  const mean = (site: number) => (count[site] ? sum[site] / count[site] : 0);
  const green = mean(1) + mean(2);
  const gain = (site: number) => {
    const value = mean(site);
    return value > 0 ? Math.min(10, Math.max(0.1, green / (2 * value))) : 1;
  };
  return [gain(redSite), 1, gain(blueSite)];
}
