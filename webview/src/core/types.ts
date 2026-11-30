/** Bayer phase of the top-left 2×2 tile of a colour filter array. */
export type Cfa = 'RGGB' | 'BGGR' | 'GRBG' | 'GBRG';
export type Align = 'auto' | 'msb' | 'lsb';
export type ByteOrder = 'le' | 'be';
export type BitDepth = 8 | 10 | 12 | 14 | 16;
/** Bit widths that MIPI packing supports. */
export type PackedBits = 10 | 12 | 14;

export const BIT_DEPTHS: readonly BitDepth[] = [8, 10, 12, 14, 16];
export const CFA_PHASES: readonly Cfa[] = ['RGGB', 'BGGR', 'GRBG', 'GBRG'];
/** Line paddings offered in the panel, in bytes; 1 means tightly packed. */
export const LINE_ALIGNS: readonly number[] = [1, 16, 32, 64, 128];

/** What the stored samples describe. */
export type SampleType = 'mono' | 'bayer' | 'yuv444' | 'yuv420' | 'yuv422';

/** How the bytes of one mono or Bayer sample are stored. */
export type Storage =
  | { kind: 'byte' }
  | { kind: 'short'; byteOrder: ByteOrder }
  | { kind: 'packed'; bits: PackedBits };

/** Byte orders a YUV image can have; which ones apply depends on the layout. */
export const YUV_ORDERS = ['YUV', 'YVU', 'UYV', 'VUY', 'I420', 'YV12', 'NV12', 'NV21', 'YUYV', 'UYVY', 'YVYU', 'VYUY'] as const;
export type YuvOrder = (typeof YUV_ORDERS)[number];
export type YuvMatrix = 'bt601' | 'bt709';
export type YuvRange = 'limited' | 'full';

export interface YuvFormat {
  order: YuvOrder;
  matrix: YuvMatrix;
  range: YuvRange;
}

/** How the bytes of a headerless file are laid out. */
export interface RawFormat {
  width: number;
  height: number;
  type: SampleType;
  /** null unless the data is Bayer. */
  cfa: Cfa | null;
  /** Number of valid bits per sample (mono and Bayer only). */
  bits: BitDepth;
  /** Where the valid bits sit inside the storage unit. */
  align: Align;
  storage: Storage;
  /** Every line is padded to a multiple of this many bytes; 1 means tightly packed. */
  lineAlign: number;
  yuv: YuvFormat;
}

export type Demosaic = 'gray' | 'mosaic' | 'nearest' | 'bilinear' | 'malvar';

/** Display settings shared by every file in the list. */
export interface DisplayParams {
  demosaic: Demosaic;
  /** Exposure relative to the stored values, in stops. */
  ev: number;
  /** Display gamma; 1 shows the stored values linearly. */
  gamma: number;
  /** True while white balance is computed per image; the gains below then only hold the manual values. */
  wbAuto: boolean;
  /** Manual white-balance gains per CFA colour, applied before demosaicing. */
  wb: [number, number, number];
  /** Index into the false-colour table, -1 for none. */
  palette: number;
  /** Paint pixels at or beyond white magenta and at or below black blue. */
  clip: boolean;
}

export const DEFAULT_DISPLAY: DisplayParams = {
  demosaic: 'bilinear',
  ev: 0,
  gamma: 2.2,
  wbAuto: true,
  wb: [1, 1, 1],
  palette: -1,
  clip: false,
};
