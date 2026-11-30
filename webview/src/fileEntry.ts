import type { FileKind } from './core/parseName';
import type { RawFormat } from './core/types';

export interface Loaded {
  bytes?: Uint8Array;
  bitmap?: ImageBitmap;
  /** RGBA bytes of a decoded standard image, for the pixel readout. */
  rgba?: Uint8ClampedArray;
  width?: number;
  height?: number;
}

export interface FileEntry {
  id: string;
  name: string;
  size: number;
  kind: FileKind;
  file: File;
  /** Present for raw files once their name and size have been interpreted. */
  format?: RawFormat;
  formatEdited?: boolean;
  /** Why the file was interpreted the way it was. */
  notes: string[];
  /** User-set display range; absent while the range follows the automatic detection. */
  levelsOverride?: { black: number; white: number };
  loaded?: Loaded;
  error?: string;
}
