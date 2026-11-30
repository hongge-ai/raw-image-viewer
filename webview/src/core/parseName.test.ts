import { describe, expect, it } from 'vitest';
import { candidateSizes, classify, interpretRaw } from './parseName';

describe('classify', () => {
  it('opens the common image formats as images', () => {
    expect(classify('shot.PNG')).toBe('image');
    expect(classify('a.b.jpeg')).toBe('image');
    expect(classify('scan.bmp')).toBe('image');
  });

  it('treats everything else as headerless data', () => {
    expect(classify('sensor.raw')).toBe('raw');
    expect(classify('frame.yuv')).toBe('raw');
    expect(classify('no-extension')).toBe('raw');
  });
});

describe('interpretRaw', () => {
  it('reads width, height and 8-bit storage from the name', () => {
    const { format, notes } = interpretRaw('Lena_512x512_8bit.raw', 512 * 512);

    expect(format.width).toBe(512);
    expect(format.height).toBe(512);
    expect(format.type).toBe('mono');
    expect(format.bits).toBe(8);
    expect(format.storage).toEqual({ kind: 'byte' });
    expect(notes).toEqual([]);
  });

  it('reads a Bayer phase and a bit depth that needs the 16-bit container', () => {
    const { format } = interpretRaw('Baboon_512x512_RGGB_10bit.raw', 512 * 512 * 2);

    expect(format.type).toBe('bayer');
    expect(format.cfa).toBe('RGGB');
    expect(format.bits).toBe(10);
    expect(format.storage).toEqual({ kind: 'short', byteOrder: 'le' });
  });

  it('recognises MIPI packing from the name and checks it against the size', () => {
    const size = 1920 * 1080 * 5 / 4;
    const { format } = interpretRaw('mipi10_1920x1080.raw', size);

    expect(format.width).toBe(1920);
    expect(format.height).toBe(1080);
    expect(format.storage).toEqual({ kind: 'packed', bits: 10 });
  });

  it('reads a semi-planar 4:2:0 file as YUV', () => {
    const { format, notes } = interpretRaw('frame_1920x1080_nv12.yuv', 1920 * 1080 * 3 / 2);

    expect(format.type).toBe('yuv420');
    expect(format.yuv.order).toBe('NV12');
    expect(notes).toEqual([]);
  });

  it('reads a packed 4:2:2 byte order as YUV', () => {
    const { format } = interpretRaw('frame_640x480_yuyv.yuv', 640 * 480 * 2);

    expect(format.type).toBe('yuv422');
    expect(format.yuv.order).toBe('YUYV');
  });

  it('notes a size that contradicts the name and falls back to a guess', () => {
    const { format, notes } = interpretRaw('Lena_512x512_8bit.raw', 1000);

    // The named size does not fit, so the viewer says so and then guesses one that does.
    expect(notes.map(note => note.key)).toEqual(['note.sizeMismatch', 'note.guessedSize']);
    expect(format.width * format.height).toBe(1000);
  });

  it('guesses a resolution when the name carries none', () => {
    const { format, notes } = interpretRaw('sensor_dump.raw', 512 * 512);

    expect(format.width * format.height).toBe(512 * 512);
    expect(notes.map(note => note.key)).toContain('note.guessedSize');
  });

  it('reports that it has no size when nothing fits', () => {
    const { notes } = interpretRaw('frame.raw', 7);

    expect(notes.map(note => note.key)).toContain('note.noSize');
  });
});

describe('candidateSizes', () => {
  it('lists a square resolution for a square file', () => {
    const { format } = interpretRaw('Lena_512x512_8bit.raw', 512 * 512);

    expect(candidateSizes(512 * 512, format)).toContainEqual([512, 512]);
  });

  it('is empty when the byte count cannot be split into whole pixels', () => {
    const { format } = interpretRaw('Lena_512x512_8bit.raw', 512 * 512);
    const packed = { ...format, storage: { kind: 'packed' as const, bits: 10 as const } };

    expect(candidateSizes(4, packed)).toEqual([]);
  });

  it('honours the limit', () => {
    const { format } = interpretRaw('Lena_512x512_8bit.raw', 512 * 512);

    expect(candidateSizes(512 * 512, format, 1)).toHaveLength(1);
  });
});
