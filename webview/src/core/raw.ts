import { chromaLineBytes, isYuv, lineBytes, neededBytes } from './layout';
import { AppError } from './errors';
import type { RawFormat } from './types';

export interface PixelBuffer {
  /** The image's bytes, starting at its first one. */
  bytes: Uint8Array;
  /** Largest stored value: 255, 65535, or 2^bits-1 for packed data. */
  containerMax: number;
  /** The samples as a row-major array, when the layout lets them be read directly. */
  flat?: Uint8Array | Uint16Array;
  /** The stored sample at (x, y); for YUV data the luma sample. */
  sample(x: number, y: number): number;
  /** The stored chroma at (x, y); YUV data only. */
  chroma?(x: number, y: number): [number, number];
}

export function containerMax(format: RawFormat): number {
  if (isYuv(format) || format.storage.kind === 'byte') return 255;
  return format.storage.kind === 'packed' ? (1 << format.storage.bits) - 1 : 65535;
}

/** Byte indexes of Y, U and V inside one packed group, for the 4:4:4 and 4:2:2 byte orders. */
const YUV444_INDEX: Record<string, [number, number, number]> = { YUV: [0, 1, 2], YVU: [0, 2, 1], UYV: [1, 0, 2], VUY: [1, 2, 0] };
/** For each 4:2:2 order: the offset of the first Y, then the indexes of U and V in the 4-byte group. */
const YUV422_INDEX: Record<string, [number, number, number]> = { YUYV: [0, 1, 3], UYVY: [1, 0, 2], YVYU: [0, 3, 1], VYUY: [1, 2, 0] };

function sampleReader(bytes: Uint8Array, format: RawFormat): (x: number, y: number) => number {
  const line = lineBytes(format);
  const storage = format.storage;
  if (storage.kind === 'byte') return (x, y) => bytes[y * line + x];
  if (storage.kind === 'short') {
    const swap = storage.byteOrder === 'be';
    return (x, y) => {
      const offset = y * line + 2 * x;
      const first = bytes[offset];
      const second = bytes[offset + 1];
      return swap ? (first << 8) | second : first | (second << 8);
    };
  }
  // MIPI stores one high byte per sample, followed by packed low bits.
  const bits = storage.bits;
  const perGroup = bits === 12 ? 2 : 4;
  const groupBytes = bits === 10 ? 5 : bits === 12 ? 3 : 7;
  const width = format.width;
  return (x, y) => {
    const first = x - (x % perGroup);
    const base = y * line + (first / perGroup) * groupBytes;
    const k = x - first;
    const ownByte = bytes[base + k];
    const trail = base + Math.min(perGroup, width - first);
    if (bits === 10) return (ownByte << 2) | ((bytes[trail] >> (2 * k)) & 3);
    if (bits === 12) return (ownByte << 4) | ((bytes[trail] >> (4 * k)) & 15);
    const fourth = bytes[trail];
    const fifth = bytes[trail + 1];
    const sixth = bytes[trail + 2];
    const low = k === 0 ? fourth & 63 : k === 1 ? (fourth >> 6) | ((fifth & 15) << 2) : k === 2 ? (fifth >> 4) | ((sixth & 3) << 4) : sixth >> 2;
    return (ownByte << 6) | low;
  };
}

function yuvReaders(bytes: Uint8Array, format: RawFormat): Pick<PixelBuffer, 'sample' | 'chroma'> {
  const line = lineBytes(format);
  const order = format.yuv.order;
  if (format.type === 'yuv444') {
    const [y, u, v] = YUV444_INDEX[order];
    return {
      sample: (x, yAt) => bytes[yAt * line + 3 * x + y],
      chroma: (x, yAt) => {
        const base = yAt * line + 3 * x;
        return [bytes[base + u], bytes[base + v]];
      },
    };
  }
  if (format.type === 'yuv422') {
    // Two neighbouring pixels share one U and one V in a four-byte group.
    const [firstY, u, v] = YUV422_INDEX[order];
    return {
      sample: (x, yAt) => bytes[yAt * line + 4 * (x >> 1) + firstY + 2 * (x & 1)],
      chroma: (x, yAt) => {
        const base = yAt * line + 4 * (x >> 1);
        return [bytes[base + u], bytes[base + v]];
      },
    };
  }
  // Planar or semi-planar: a full luma plane, then the chroma at half resolution in both directions.
  const chromaLine = chromaLineBytes(format);
  const lumaBytes = line * format.height;
  const chromaBytes = chromaLine * Math.ceil(format.height / 2);
  const planar = (x: number, y: number) => lumaBytes + (y >> 1) * chromaLine + (x >> 1);
  const luma = (x: number, y: number) => bytes[y * line + x];
  if (order === 'I420') return { sample: luma, chroma: (x, y) => { const at = planar(x, y); return [bytes[at], bytes[at + chromaBytes]]; } };
  if (order === 'YV12') return { sample: luma, chroma: (x, y) => { const at = planar(x, y); return [bytes[at + chromaBytes], bytes[at]]; } };
  const semiPlanar = (x: number, y: number) => lumaBytes + (y >> 1) * chromaLine + 2 * (x >> 1);
  if (order === 'NV12') return { sample: luma, chroma: (x, y) => { const at = semiPlanar(x, y); return [bytes[at], bytes[at + 1]]; } };
  return { sample: luma, chroma: (x, y) => { const at = semiPlanar(x, y); return [bytes[at + 1], bytes[at]]; } };
}

/** View the file's bytes as one image according to the format. */
export function slicePixels(fileBytes: Uint8Array, format: RawFormat): PixelBuffer {
  const needed = neededBytes(format);
  if (needed === null) throw new AppError('error.noSize');
  if (fileBytes.byteLength < needed) {
    throw new AppError('error.notEnoughData', {
      actual: fileBytes.byteLength,
      width: format.width,
      height: format.height,
      type: format.type.toUpperCase(),
      needed,
    });
  }
  const bytes = fileBytes.subarray(0, needed);
  const max = containerMax(format);
  if (isYuv(format)) return { bytes, containerMax: max, ...yuvReaders(bytes, format) };

  const sample = sampleReader(bytes, format);
  // Samples can be read straight from the file when every line is tight and little-endian.
  const { width, height, storage } = format;
  let flat: PixelBuffer['flat'];
  if (lineBytes(format) === width * (storage.kind === 'short' ? 2 : 1)) {
    if (storage.kind === 'byte') flat = bytes;
    else if (storage.kind === 'short' && storage.byteOrder === 'le' && bytes.byteOffset % 2 === 0) flat = new Uint16Array(bytes.buffer, bytes.byteOffset, width * height);
  }
  return { bytes, containerMax: max, flat, sample };
}
