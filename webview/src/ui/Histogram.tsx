import { useMemo } from 'react';
import { useT } from '../i18nContext';
import type { PixelBuffer } from '../core/raw';

interface Props {
  slice: PixelBuffer;
  width: number;
  height: number;
  yuv: boolean;
}

export function Histogram({ slice, width, height, yuv }: Props) {
  const t = useT();
  const bins = useMemo(() => {
    const counts = new Uint32Array(128);
    const step = Math.max(1, Math.ceil(Math.sqrt(width * height / 250_000))) | 1;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const index = Math.floor(slice.sample(x, y) * counts.length / (slice.containerMax + 1));
        counts[index]++;
      }
    }
    const peak = Math.max(1, ...counts);
    return Array.from(counts, count => count / peak);
  }, [slice, width, height]);

  return (
    <section className="panel-section">
      <h3>{t(yuv ? 'histogram.y' : 'histogram.raw')}</h3>
      <svg className="histogram" viewBox="0 0 128 48" preserveAspectRatio="none" role="img" aria-label={t('histogram.label')}>
        {bins.map((fraction, index) => (
          <rect key={index} x={index} y={48 * (1 - fraction)} width={1} height={48 * fraction} />
        ))}
      </svg>
      <div className="histogram-axis"><span>0</span><span>{slice.containerMax}</span></div>
    </section>
  );
}
