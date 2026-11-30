import { ordersFor } from './layout';
import type { BitDepth, RawFormat, SampleType, Storage, YuvOrder } from './types';

export function defaultFormat(): RawFormat {
  return {
    width: 0,
    height: 0,
    type: 'mono',
    cfa: null,
    bits: 8,
    align: 'auto',
    storage: { kind: 'byte' },
    lineAlign: 1,
    yuv: { order: 'I420', matrix: 'bt601', range: 'limited' },
  };
}

/** The same bytes read as another kind of image. */
export function withType(format: RawFormat, type: SampleType): RawFormat {
  const next: RawFormat = { ...format, type, cfa: type === 'bayer' ? format.cfa ?? 'RGGB' : null };
  if (type.startsWith('yuv') && !ordersFor(type).includes(format.yuv.order)) {
    next.yuv = { ...format.yuv, order: ordersFor(type)[0] };
  }
  return next;
}

/** The same samples stored another way; the valid bit depth follows the storage. */
export function withStorage(format: RawFormat, storage: Storage): RawFormat {
  const bits: BitDepth = storage.kind === 'byte' ? 8 : storage.kind === 'packed' ? storage.bits : format.bits === 8 ? 16 : format.bits;
  return { ...format, storage, bits };
}

/** The same samples with another valid bit depth; 8 bits fit one byte, anything else needs the 16-bit container. */
export function withBits(format: RawFormat, bits: BitDepth): RawFormat {
  if (format.storage.kind === 'packed') return format;
  const storage: Storage = bits === 8 ? { kind: 'byte' } : format.storage.kind === 'short' ? format.storage : { kind: 'short', byteOrder: 'le' };
  return { ...format, storage, bits };
}

export function withYuvOrder(format: RawFormat, order: YuvOrder): RawFormat {
  return { ...format, yuv: { ...format.yuv, order } };
}
