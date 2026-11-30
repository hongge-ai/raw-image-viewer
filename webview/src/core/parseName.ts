import { defaultFormat, withStorage, withType } from './formats';
import { bytesPerPixel, neededBytes } from './layout';
import { BIT_DEPTHS } from './types';
import type { Note } from '../fileEntry';
import type { Align, BitDepth, Cfa, PackedBits, RawFormat, SampleType, YuvOrder } from './types';

export type FileKind = 'raw' | 'image';

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp', 'avif']);
const KNOWN_ASPECTS = [1, 5 / 4, 4 / 3, 3 / 2, 16 / 9, 2];

/** Decide how to open a file from its extension; anything that is not a common image is treated as headerless data. */
export function classify(name: string): FileKind {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext) ? 'image' : 'raw';
}

interface Hints {
  width?: number;
  height?: number;
  bits?: BitDepth;
  align?: Align;
  cfa?: Cfa | 'bayer';
  /** YUV layout and byte order, when the name says so. */
  yuv?: SampleType;
  order?: YuvOrder;
  /** The name marks the file as YUV without saying which layout. */
  yuvFile?: boolean;
  packed?: boolean;
}

/** YUV keywords, most specific first; each implies a layout and a byte order. */
const YUV_KEYWORDS: [RegExp, SampleType, YuvOrder][] = [
  [/nv21/i, 'yuv420', 'NV21'],
  [/nv12/i, 'yuv420', 'NV12'],
  [/yv12/i, 'yuv420', 'YV12'],
  [/yuv420/i, 'yuv420', 'I420'],
  [/vyuy/i, 'yuv422', 'VYUY'],
  [/yvyu/i, 'yuv422', 'YVYU'],
  [/uyvy/i, 'yuv422', 'UYVY'],
  [/yuy[gv]|yuy2|yuv422/i, 'yuv422', 'YUYV'],
  [/yuv444/i, 'yuv444', 'YUV'],
];

function readHints(name: string, size: number): Hints {
  const h: Hints = {};
  // One, two or one and a half bytes per pixel all count as a fit.
  const holds = (width: number, height: number) => size === width * height || size === 2 * width * height || 2 * size === 3 * width * height;

  // w2688_h1520 / W4032H3024, then 3840X2160 / 512x512 / 1920*1080, then 4608_3456
  const dims = name.match(/(?:^|[^a-z0-9])w\s*(\d+)[_\s-]*h\s*(\d+)/i)
    ?? name.match(/(?:^|\D)(\d{1,5})\s*[x×*]\s*(\d{1,5})(?!\d)/i);
  // An aspect ratio such as "16x9" is not an image size; the fit check below rejects the rest.
  if (dims && +dims[1] >= 16 && +dims[2] >= 8) {
    h.width = +dims[1];
    h.height = +dims[2];
  } else {
    // "1920_1080" is ambiguous with sequence numbers, so only a pair that fits the file counts.
    const pair = [...name.matchAll(/(?:^|\D)(\d{3,5})_(\d{3,5})(?!\d)/g)].find(m => holds(+m[1], +m[2]));
    if (pair) {
      h.width = +pair[1];
      h.height = +pair[2];
    }
  }

  // "10msb" / "lsb_12" are the most specific (valid bits and placement), then "10bit", then the
  // bit width inside a packing keyword such as "raw12" or "mipi10", then the 10 in "_10_RGGB"
  const depth = name.match(/(?:^|\D)(\d{1,2})\s*(?:msb|lsb)/i)
    ?? name.match(/(?:^|\D)(?:msb|lsb)[_\s-]*(\d{1,2})(?!\d)/i)
    ?? name.match(/(?:^|\D)(\d{1,2})\s*bit(?![a-z])/i)
    ?? name.match(/(?:^|[^a-z])raw[_\s-]*(\d{1,2})(?!\d)/i)
    ?? name.match(/(?:mipi|packed)[_\s-]*(\d{1,2})(?!\d)/i)
    ?? name.match(/_(\d{1,2})_(?:rggb|bggr|grbg|gbrg)/i);
  const bits = +(depth?.[1] ?? 0);
  if ((BIT_DEPTHS as readonly number[]).includes(bits)) h.bits = bits as BitDepth;
  const placement = name.match(/(?:^|[^a-z])(msb|lsb)(?![a-z])/i);
  if (placement) h.align = placement[1].toLowerCase() as Align;

  const phase = name.match(/rggb|bggr|grbg|gbrg/i);
  if (phase) h.cfa = phase[0].toUpperCase() as Cfa;
  else if (/(?:^|[._-])(?:bayer|cfa|bay)(?:$|[._-])/i.test(name)) h.cfa = 'bayer';

  const yuv = YUV_KEYWORDS.find(([pattern]) => pattern.test(name));
  if (yuv) {
    h.yuv = yuv[1];
    h.order = yuv[2];
  }
  h.yuvFile = /(?:^|[._-])yuv/i.test(name);
  h.packed = !yuv && /(?:^|[^a-z])raw[_\s-]*(?:10|12|14)(?!\d)|mipi|packed/i.test(name);
  return h;
}

const score = (w: number, h: number) => {
  const ratio = w / h;
  const aspect = Math.min(...KNOWN_ASPECTS.map(known => Math.abs(Math.log(ratio / known))));
  // Prefer sizes that sit on typical sensor strides; 1080 is 8-aligned but not 16.
  const alignment = w % 16 === 0 && h % 16 === 0 ? 0 : w % 8 === 0 && h % 8 === 0 ? 0.05 : w % 2 === 0 && h % 2 === 0 ? 0.15 : 0.4;
  return aspect + alignment;
};

/** Resolutions whose pixel count accounts for exactly `size` bytes in this format, most plausible first. */
export function candidateSizes(size: number, format: RawFormat, limit = 8): [number, number][] {
  const [numerator, denominator] = bytesPerPixel(format);
  if (size <= 0 || (size * denominator) % numerator !== 0) return [];
  const pixels = (size * denominator) / numerator;
  const found: [number, number][] = [];
  for (let h = 16; h * h <= pixels; h++) {
    if (pixels % h) continue;
    const w = pixels / h;
    if (w / h > 4) continue;
    found.push([w, h]);
  }
  return found.sort((a, b) => score(a[0], a[1]) - score(b[0], b[1])).slice(0, limit);
}

/** Readings of the file to try, most likely first. */
function variants(base: RawFormat, hints: Hints): RawFormat[] {
  if (base.type.startsWith('yuv')) {
    const others: SampleType[] = (['yuv420', 'yuv422', 'yuv444'] as const).filter(type => type !== base.type);
    return [base, ...others.map(type => withType(base, type))];
  }
  const readings: RawFormat[] = [];
  // A file marked as YUV is read as plain samples only if no layout accounts for its size.
  if (hints.yuvFile) readings.push(...(['yuv420', 'yuv422', 'yuv444'] as const).map(type => withType(base, type)));
  if (hints.packed) {
    const bits: PackedBits = hints.bits === 12 || hints.bits === 14 ? hints.bits : 10;
    readings.push(withStorage(base, { kind: 'packed', bits }));
  }
  const short = withStorage(base, { kind: 'short', byteOrder: 'le' });
  // Without a bit depth, one byte per sample is the more common guess; with one, follow it.
  readings.push(...(hints.bits && hints.bits !== 8 ? [short, withStorage(base, { kind: 'byte' })] : [withStorage(base, { kind: 'byte' }), short]));
  return readings;
}

function describe(base: RawFormat, chosen: RawFormat, hintedBits: boolean): Note[] {
  if (chosen.type.startsWith('yuv') && base.type !== chosen.type) {
    return [{ key: 'note.yuvBySize', params: { layout: chosen.type.slice(3) } }];
  }
  if (chosen.storage.kind === 'short' && base.storage.kind === 'byte') {
    return [{ key: hintedBits ? 'note.shortOverByte' : 'note.shortNoDepth' }];
  }
  if (chosen.storage.kind === 'byte' && base.storage.kind === 'short') {
    return [{ key: 'note.byteOverShort', params: { bits: base.bits } }];
  }
  if (chosen.storage.kind === 'packed') {
    return [{ key: 'note.packedByHint', params: { bits: chosen.storage.bits } }];
  }
  if (base.storage.kind === 'packed') return [{ key: 'note.packedMismatch' }];
  return [];
}

/** Work out dimensions, data type and storage from a headerless file's name and size. */
export function interpretRaw(name: string, size: number): { format: RawFormat; notes: Note[] } {
  const notes: Note[] = [];
  const hints = readHints(name, size);
  let base = withType(defaultFormat(), hints.yuv ?? (hints.cfa ? 'bayer' : 'mono'));
  if (hints.cfa && hints.cfa !== 'bayer') base.cfa = hints.cfa;
  else if (hints.cfa === 'bayer') notes.push({ key: 'note.defaultCfa' });
  if (hints.order) base.yuv.order = hints.order;
  if (hints.bits) {
    // More than 8 bits only fit the 16-bit container; packing is decided further below.
    base.bits = hints.bits;
    if (hints.bits !== 8) base = withStorage(base, { kind: 'short', byteOrder: 'le' });
  }
  base.align = hints.align ?? 'auto';

  let format: RawFormat | null = null;
  const named: [number, number] | null = hints.width && hints.height ? [hints.width, hints.height] : null;
  if (named) {
    const sized = variants(base, hints).map(variant => ({ variant, need: neededBytes({ ...variant, width: named[0], height: named[1] }) ?? 0 }));
    const fit = sized.find(entry => entry.need === size) ?? sized.find(entry => entry.need !== 0 && entry.need < size);
    if (fit) {
      format = { ...fit.variant, width: named[0], height: named[1] };
      notes.push(...describe(base, format, !!hints.bits));
      if (fit.need !== size) {
        notes.push({ key: 'note.trailingBytes', params: { extra: size - fit.need, used: fit.need } });
      }
    } else {
      notes.push({ key: 'note.sizeMismatch', params: { width: named[0], height: named[1], size } });
    }
  }
  if (!format) {
    // No usable size in the name: take the best-looking resolution that accounts for the bytes.
    const guess = variants(base, hints).flatMap(variant => candidateSizes(size, variant, 1).map(([w, h]) => ({ variant, w, h })))[0];
    if (guess) {
      format = { ...guess.variant, width: guess.w, height: guess.h };
      notes.push({ key: 'note.guessedSize', params: { width: guess.w, height: guess.h } });
    } else {
      format = base;
      notes.push({ key: 'note.noSize' });
    }
  }
  return { format, notes };
}
