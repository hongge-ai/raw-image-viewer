export interface Palette {
  id: string;
  /** Message key for the name shown in the palette list. */
  labelKey: string;
  /** RGB stops from darkest to brightest, spaced evenly over 0..1. */
  stops: [number, number, number][];
}

/** False-colour tables, in the order they sit in the lookup texture. */
export const PALETTES: Palette[] = [
  {
    id: 'iron',
    labelKey: 'palette.iron',
    stops: [[0, 0, 0.02], [0.25, 0, 0.4], [0.85, 0.05, 0.05], [1, 0.35, 0], [1, 0.85, 0.1], [1, 1, 0.96]],
  },
  {
    id: 'rainbow',
    labelKey: 'palette.rainbow',
    stops: [[0, 0, 0.5], [0, 0, 1], [0, 1, 1], [1, 1, 0], [1, 0, 0], [0.5, 0, 0]],
  },
  {
    id: 'fire',
    labelKey: 'palette.fire',
    stops: [[0, 0, 0], [0.5, 0, 0], [1, 0.4, 0], [1, 1, 0], [1, 1, 1]],
  },
  {
    id: 'viridis',
    labelKey: 'palette.viridis',
    stops: [
      [0.267, 0.005, 0.329], [0.283, 0.141, 0.458], [0.254, 0.265, 0.53], [0.207, 0.372, 0.553],
      [0.164, 0.471, 0.558], [0.128, 0.567, 0.551], [0.135, 0.659, 0.518], [0.267, 0.749, 0.441],
      [0.478, 0.821, 0.318], [0.741, 0.873, 0.15], [0.993, 0.906, 0.144],
    ],
  },
];

export const LUT_WIDTH = 256;

/** One row per palette; the shader uses the palette index as the texture's vertical axis. */
export function buildLut(): Uint8Array {
  const lut = new Uint8Array(LUT_WIDTH * PALETTES.length * 3);
  PALETTES.forEach((palette, row) => {
    const { stops } = palette;
    for (let i = 0; i < LUT_WIDTH; i++) {
      const t = (i / (LUT_WIDTH - 1)) * (stops.length - 1);
      const s = Math.min(stops.length - 2, Math.floor(t));
      const f = t - s;
      for (let c = 0; c < 3; c++) {
        lut[(row * LUT_WIDTH + i) * 3 + c] = Math.round(255 * (stops[s][c] * (1 - f) + stops[s + 1][c] * f));
      }
    }
  });
  return lut;
}
