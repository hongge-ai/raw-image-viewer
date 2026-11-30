import { useMemo } from 'react';
import { autoWhiteBalance, levelsFor, pixelStats, sampledStats } from '../core/analyze';
import type { Levels } from '../core/analyze';
import { chromaLineBytes, isYuv, lineBytes, yuvOrderIndex } from '../core/layout';
import { candidateSizes } from '../core/parseName';
import { slicePixels } from '../core/raw';
import type { PixelBuffer } from '../core/raw';
import type { Cfa, DisplayParams } from '../core/types';
import type { FrameParams, FrameSource } from '../engine/renderer';
import type { FileEntry } from '../fileEntry';
import { imagePixelReader, rawPixelReader } from './pixelText';
import type { PixelReader } from './pixelText';

export interface Frame {
  source: FrameSource | null;
  params: FrameParams | null;
  /** Text describing the pixel at (x, y), or null off the image. */
  readout: PixelReader | null;
  levels: Levels | null;
  /** White-balance gains in effect, automatic or manual. */
  wb: readonly [number, number, number];
  slice: PixelBuffer | null;
  /** Resolutions that account for the file's size under the current format. */
  candidates: readonly [number, number][];
  /** Why the current format cannot be shown. */
  error: string | null;
}

/** What the current file holds, independent of how it is displayed. */
interface Content {
  source: FrameSource | null;
  readout: PixelReader | null;
  levels: Levels | null;
  slice: PixelBuffer | null;
  candidates: readonly [number, number][];
  error: string | null;
}

const NOTHING: Content = { source: null, readout: null, levels: null, slice: null, candidates: [], error: null };

/**
 * Everything the viewer needs to show the current file with the current display settings.
 *
 * The work is split in two layers. The content layer decodes the file and only runs again when the
 * file or its format changes; the source it returns keeps its identity meanwhile, which is what
 * tells the viewer that the image on screen is still the same one. Display settings are applied
 * in the second layer, so tweaking a slider neither redoes the decoding nor resets the view.
 */
export function useFrame(entry: FileEntry | null, display: DisplayParams): Frame {
  const kind = entry?.kind;
  const format = entry?.format;
  const loaded = entry?.loaded;
  const override = entry?.levelsOverride;
  const size = entry?.size ?? 0;

  const content = useMemo<Content>(() => {
    if (!kind || !loaded) return NOTHING;
    if (kind === 'image' && loaded.bitmap) {
      const { width, height, rgba } = loaded;
      return {
        source: { kind: 'image', bitmap: loaded.bitmap },
        readout: rgba && width && height ? imagePixelReader(rgba, width, height) : null,
        levels: null,
        slice: null,
        candidates: [],
        error: null,
      };
    }
    if (kind === 'raw' && format && loaded.bytes) {
      const { width, height } = format;
      // The candidates only depend on the byte count, so they stay available when decoding fails.
      const candidates = candidateSizes(size, format, 6);
      try {
        const slice = slicePixels(loaded.bytes, format);
        if (isYuv(format)) {
          return {
            source: {
              kind: 'yuv',
              bytes: slice.bytes,
              lineBytes: lineBytes(format),
              chromaLineBytes: chromaLineBytes(format),
              layout: Number(format.type.slice(3)) as 444 | 420 | 422,
              order: yuvOrderIndex(format.yuv.order),
              width,
              height,
            },
            readout: rawPixelReader(slice, format),
            levels: null,
            slice,
            candidates,
            error: null,
          };
        }
        const levels: Levels = override
          ? { ...override, note: [{ key: 'levels.manual' }] }
          : levelsFor(format, slice.flat ? pixelStats(slice.flat) : sampledStats(slice.sample, width, height), slice.containerMax);
        const { storage } = format;
        return {
          source: {
            kind: 'raw',
            bytes: slice.bytes,
            lineBytes: lineBytes(format),
            packing: storage.kind === 'byte' ? 0 : storage.kind === 'short' ? 1 : storage.bits,
            bigEndian: storage.kind === 'short' && storage.byteOrder === 'be',
            valueMax: slice.containerMax,
            width,
            height,
          },
          readout: rawPixelReader(slice, format),
          levels,
          slice,
          candidates,
          error: null,
        };
      } catch (e) {
        return { ...NOTHING, candidates, error: e instanceof Error ? e.message : String(e) };
      }
    }
    return NOTHING;
  }, [kind, format, loaded, override, size]);

  const cfa: Cfa | null = format?.cfa ?? null;

  // White balance follows the display settings; the automatic gains come from the image itself.
  const wb = useMemo<readonly [number, number, number]>(() => {
    const { slice, levels, source } = content;
    if (!display.wbAuto || !cfa || !slice || !source || source.kind !== 'raw') return display.wb;
    return autoWhiteBalance(slice.sample, source.width, source.height, cfa, levels?.black ?? 0);
  }, [content, display.wbAuto, display.wb, cfa]);

  const params = useMemo<FrameParams | null>(() => {
    const source = content.source;
    if (!source) return null;
    if (source.kind === 'image') {
      return { cfa: null, black: 0, white: 255, demosaic: 'gray', wb, ev: display.ev, gamma: 1, palette: display.palette, clip: false, yuv: null };
    }
    const levels = content.levels ?? { black: 0, white: 255 };
    return {
      cfa: source.kind === 'raw' ? cfa : null,
      black: levels.black,
      white: levels.white,
      demosaic: display.demosaic,
      wb,
      ev: display.ev,
      // Raw data is linear and gets the display gamma; YUV is already display-ready.
      gamma: source.kind === 'raw' ? display.gamma : 1,
      palette: display.palette,
      clip: source.kind === 'raw' && display.clip,
      yuv: source.kind === 'yuv' ? format?.yuv ?? null : null,
    };
  }, [content, wb, cfa, format, display]);

  return useMemo<Frame>(() => ({ ...content, wb, params }), [content, wb, params]);
}
