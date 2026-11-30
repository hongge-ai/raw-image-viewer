import { isYuv } from '../core/layout';
import type { PixelBuffer } from '../core/raw';
import type { RawFormat } from '../core/types';

/** Text describing the pixel at (x, y), or null when it is outside the image. */
export type PixelReader = (x: number, y: number) => string | null;

const inside = (x: number, y: number, width: number, height: number) => x >= 0 && y >= 0 && x < width && y < height;

/** Reads a raw or YUV image's samples straight from the file bytes. */
export function rawPixelReader(slice: PixelBuffer, format: RawFormat): PixelReader {
  const { width, height } = format;
  const { sample } = slice;
  if (isYuv(format)) {
    const chroma = slice.chroma;
    if (!chroma) return () => null;
    return (x, y) => (inside(x, y, width, height) ? `Y ${sample(x, y)}   U ${chroma(x, y)[0]}   V ${chroma(x, y)[1]}` : null);
  }
  const digits = slice.containerMax > 255 ? 4 : 2;
  const cfa = format.cfa;
  return (x, y) => {
    if (!inside(x, y, width, height)) return null;
    const value = sample(x, y);
    const hex = value.toString(16).toUpperCase().padStart(digits, '0');
    // CFA names list the 2×2 tile row by row, so the site number doubles as a letter index.
    const color = cfa ? `   ${cfa[((y & 1) << 1) | (x & 1)]}` : '';
    return `${value}  (0x${hex})${color}`;
  };
}

/** Reads the decoded pixels of a standard image. */
export function imagePixelReader(rgba: Uint8ClampedArray, width: number, height: number): PixelReader {
  return (x, y) => {
    if (!inside(x, y, width, height)) return null;
    const i = (y * width + x) * 4;
    return `R ${rgba[i]}   G ${rgba[i + 1]}   B ${rgba[i + 2]}`;
  };
}
