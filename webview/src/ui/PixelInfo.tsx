import { useHover } from './hoverStore';

/** Readout of the pixel under the pointer, pinned to the corner of the viewer. */
export function PixelInfo() {
  const text = useHover();
  return <div className="pixel-info">{text ?? '悬停查看像素 · 单击锁定'}</div>;
}
