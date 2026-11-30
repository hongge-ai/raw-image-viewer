import { YUV_ORDERS } from './types';
import type { RawFormat, SampleType, YuvOrder } from './types';

const alignUp = (value: number, to: number) => Math.ceil(value / to) * to;

export const isYuv = (format: RawFormat) => format.type.startsWith('yuv');

/** Bytes one pixel occupies before any line padding, as an exact fraction. */
export function bytesPerPixel(format: RawFormat): [number, number] {
  switch (format.type) {
    case 'yuv444': return [3, 1];
    case 'yuv422': return [2, 1];
    case 'yuv420': return [3, 2];
  }
  if (format.storage.kind === 'byte') return [1, 1];
  if (format.storage.kind === 'short') return [2, 1];
  return format.storage.bits === 10 ? [5, 4] : format.storage.bits === 12 ? [3, 2] : [7, 4];
}

/** Bytes in one line of the sample (luma) plane, padding included. */
export function lineBytes(format: RawFormat): number {
  if (format.type === 'yuv420') return alignUp(format.width, format.lineAlign);
  const [numerator, denominator] = bytesPerPixel(format);
  return alignUp(Math.ceil((format.width * numerator) / denominator), format.lineAlign);
}

/**
 * Bytes in one line of chroma; equal to `lineBytes` unless the chroma is planar. Semi-planar 4:2:0
 * interleaves U and V in one plane, so its lines are twice as long as a planar plane's.
 */
export function chromaLineBytes(format: RawFormat): number {
  if (format.type !== 'yuv420') return lineBytes(format);
  const samples = Math.ceil(format.width / 2);
  return alignUp(chromaPlanes(format) === 1 ? 2 * samples : samples, format.lineAlign);
}

/** How many separate chroma planes the layout stores: two for planar 4:2:0, otherwise one. */
export function chromaPlanes(format: RawFormat): number {
  return format.type === 'yuv420' && (format.yuv.order === 'I420' || format.yuv.order === 'YV12') ? 2 : 1;
}

/** Number of bytes the whole image occupies, or null while width or height is unset. */
export function neededBytes(format: RawFormat): number | null {
  const { width, height } = format;
  if (!(width > 0) || !(height > 0) || !Number.isInteger(width) || !Number.isInteger(height)) return null;
  if (format.type === 'yuv420') {
    return lineBytes(format) * height + chromaPlanes(format) * chromaLineBytes(format) * Math.ceil(height / 2);
  }
  return lineBytes(format) * height;
}

/** Byte orders that make sense for a YUV layout. */
export function ordersFor(type: SampleType): readonly YuvOrder[] {
  switch (type) {
    case 'yuv444': return ['YUV', 'YVU', 'UYV', 'VUY'];
    case 'yuv420': return ['I420', 'YV12', 'NV12', 'NV21'];
    case 'yuv422': return ['YUYV', 'UYVY', 'YVYU', 'VYUY'];
    default: return [];
  }
}

/** Position of a YUV order in `YUV_ORDERS`; the shader selects its branches by it. */
export const yuvOrderIndex = (order: YuvOrder) => YUV_ORDERS.indexOf(order);
