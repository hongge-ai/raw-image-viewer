import { describe, expect, it } from 'vitest';
import { pngName } from './exportImage';

describe('pngName', () => {
  it('replaces the extension and adds the size', () => {
    expect(pngName('Lena_512x512_8bit.raw', 512, 512)).toBe('Lena_512x512_8bit_512x512.png');
  });

  it('keeps dots inside the stem', () => {
    expect(pngName('frame.001.yuv', 1920, 1080)).toBe('frame.001_1920x1080.png');
  });

  it('handles a name with no extension', () => {
    expect(pngName('sensor', 64, 32)).toBe('sensor_64x32.png');
  });

  it('does not treat a leading dot as an extension', () => {
    expect(pngName('.hidden', 8, 8)).toBe('.hidden_8x8.png');
  });
});
