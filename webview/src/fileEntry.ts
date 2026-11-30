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
  /** Set by the browser pickers and drag-and-drop. */
  file?: File;
  /** Set inside VS Code: the webview URI the bytes are fetched from. */
  uri?: string;
  /** Present for raw files once their name and size have been interpreted. */
  format?: RawFormat;
  formatEdited?: boolean;
  /** Why the file was interpreted the way it was. Keys, so the readout follows the UI language. */
  notes: Note[];
  /** User-set display range; absent while the range follows the automatic detection. */
  levelsOverride?: { black: number; white: number };
  loaded?: Loaded;
  error?: string;
}

/** A message key with the values it interpolates. */
export interface Note {
  key: string;
  params?: Record<string, string | number>;
}
