import { useHover } from './hoverStore';
import { useT } from '../i18nContext';

/** Readout of the pixel under the pointer, pinned to the corner of the viewer. */
export function PixelInfo() {
  const t = useT();
  const text = useHover();
  return <div className="pixel-info">{text ?? t('viewer.pixelHint')}</div>;
}
