import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent, RefObject } from 'react';
import type { FrameParams, FrameSource } from '../engine/renderer';
import { RawRenderer } from '../engine/renderer';
import { useI18n } from '../i18nContext';
import { AppError } from '../core/errors';
import { errorText } from './errorText';
import type { PixelReader } from './pixelText';

export interface ViewPosition { zoom: number; x: number; y: number }
export interface PixelPoint { x: number; y: number }

export interface ViewBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface ViewerApi {
  bounds: (zoom: number) => ViewBounds | null;
  fit: () => void;
  position: () => ViewPosition | null;
  actual: () => void;
  follow: (position: ViewPosition) => void;
}

interface Props {
  pixel: PixelPoint | null;
  locked: boolean;
  onPixel: (point: PixelPoint | null, lock?: boolean) => void;
  onNavigate: (position: ViewPosition) => void;
  source: FrameSource | null;
  params: FrameParams | null;
  readout: PixelReader | null;
  /** Shown over the canvas instead of an image. */
  notice?: string | null;
  api: RefObject<ViewerApi | null>;
  /** The pixel outline and the zoom chip; off for a layer stacked over another view. */
  chrome?: boolean;
}

interface View {
  /** CSS pixels per image pixel. */
  zoom: number;
  /** CSS pixels from the canvas's top-left corner to the image's. */
  x: number;
  y: number;
}

const MIN_ZOOM = 0.005;
const MAX_ZOOM = 64;
/** Below this zoom the hovered-pixel outline is thinner than a screen pixel. */
const OUTLINE_ZOOM = 6;
/** Dragging fewer pixels than this still counts as hovering, so a click never nudges the view. */
const DRAG_THRESHOLD = 3;
const EDGE_MARGIN = 0.1;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function axisBounds(image: number, viewport: number, zoom: number, margin: number): [number, number] {
  if (image * zoom <= viewport) return [image / 2, image / 2];
  const inset = (viewport / 2 - margin) / zoom;
  return [inset, image - inset];
}

function sizeOf(source: FrameSource): [number, number] {
  return source.kind === 'image' ? [source.bitmap.width, source.bitmap.height] : [source.width, source.height];
}

export function Viewer({ pixel, locked, onPixel, onNavigate, source, params, readout, notice, api, chrome = true }: Props) {
  const i18n = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<RawRenderer | null>(null);
  const view = useRef<View>({ zoom: 1, x: 0, y: 0 });
  /** True while the view tracks the canvas size; any manual zoom or pan turns it off. */
  const autoFit = useRef(true);
  const drag = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const hovered = useRef<{ x: number; y: number } | null>(null);
  const outlineRef = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const timer = useRef(0);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [error, setError] = useState<unknown>(null);
  // The draw reads the latest parameters through a ref so that it keeps one identity: the effects
  // below must not run again whenever a display setting changes, or the view would reset to fit.
  const pixelRef = useRef(pixel);
  pixelRef.current = pixel;
  const paramsRef = useRef(params);
  paramsRef.current = params;

  /** Coalesce requests so any number of changes lead to at most one draw per animation frame. */
  const scheduleDraw = useCallback(() => {
    if (frame.current) return;
    const run = () => {
      clearTimeout(timer.current);
      frame.current = 0;
      const canvas = canvasRef.current;
      const active = renderer.current;
      if (!canvas || !active) return;
      const current = view.current;
      const latest = paramsRef.current;
      if (latest) {
        // The backing store is denser than the CSS layout on high-DPI screens.
        const kx = canvas.width / Math.max(1, canvas.clientWidth);
        const ky = canvas.height / Math.max(1, canvas.clientHeight);
        active.draw(latest, { scaleX: current.zoom * kx, scaleY: current.zoom * ky, x: current.x * kx, y: current.y * ky });
      }
      const box = outlineRef.current;
      const over = hovered.current;
      if (!box) return;
      if (!over || !latest || current.zoom < OUTLINE_ZOOM && !pixelRef.current) {
        box.style.display = 'none';
      } else {
        box.style.display = 'block';
        box.style.transform = `translate(${current.x + over.x * current.zoom}px, ${current.y + over.y * current.zoom}px)`;
        box.style.width = box.style.height = `${Math.max(5, current.zoom)}px`;
      }
    };
    frame.current = requestAnimationFrame(run);
    // Animation frames are suspended while the page is hidden; the timer still gets the canvas up to date.
    timer.current = window.setTimeout(run, 120);
  }, []);

  const fit = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !source) return;
    const [width, height] = sizeOf(source);
    const zoom = clamp(Math.min(canvas.clientWidth / width, canvas.clientHeight / height), MIN_ZOOM, 1);
    view.current = { zoom, x: (canvas.clientWidth - width * zoom) / 2, y: (canvas.clientHeight - height * zoom) / 2 };
    autoFit.current = true;
    setZoomPercent(zoom * 100);
    scheduleDraw();
  }, [source, scheduleDraw]);

  const navigation = useRef(onNavigate);
  navigation.current = onNavigate;
  const position = useCallback((): ViewPosition | null => {
    const canvas = canvasRef.current;
    if (!canvas || !source) return null;
    const { x, y, zoom } = view.current;
    return { zoom, x: (canvas.clientWidth / 2 - x) / zoom, y: (canvas.clientHeight / 2 - y) / zoom };
  }, [source]);

  const bounds = useCallback((zoom: number): ViewBounds | null => {
    const canvas = canvasRef.current;
    if (!canvas || !source) return null;
    const [width, height] = sizeOf(source);
    const margin = Math.min(canvas.clientWidth, canvas.clientHeight) * EDGE_MARGIN;
    const [left, right] = axisBounds(width, canvas.clientWidth, zoom, margin);
    const [top, bottom] = axisBounds(height, canvas.clientHeight, zoom, margin);
    return { left, right, top, bottom };
  }, [source]);

  const constrain = useCallback(() => {
    const canvas = canvasRef.current;
    const current = position();
    if (!canvas || !current) return;
    const limit = bounds(current.zoom);
    if (!limit) return;
    view.current.x = canvas.clientWidth / 2 - clamp(current.x, limit.left, limit.right) * current.zoom;
    view.current.y = canvas.clientHeight / 2 - clamp(current.y, limit.top, limit.bottom) * current.zoom;
  }, [bounds, position]);

  const publishView = useCallback(() => {
    constrain();
    const next = position();
    if (next) navigation.current(next);
  }, [constrain, position]);

  const follow = useCallback(({ zoom, x, y }: ViewPosition) => {
    const canvas = canvasRef.current;
    if (!canvas || !source) return;
    autoFit.current = false;
    view.current = { zoom, x: canvas.clientWidth / 2 - x * zoom, y: canvas.clientHeight / 2 - y * zoom };
    setZoomPercent(zoom * 100);
    scheduleDraw();
  }, [source, scheduleDraw]);

  /** Zoom to `zoom`, keeping the image point under the canvas pixel (mx, my) in place. */
  const zoomAt = useCallback((mx: number, my: number, zoom: number) => {
    const current = view.current;
    current.x = mx - ((mx - current.x) / current.zoom) * zoom;
    current.y = my - ((my - current.y) / current.zoom) * zoom;
    current.zoom = zoom;
    autoFit.current = false;
    setZoomPercent(zoom * 100);
    scheduleDraw();
    publishView();
  }, [scheduleDraw, publishView]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let created: RawRenderer;
    try {
      created = new RawRenderer(canvas);
    } catch (e) {
      setError(e);
      return;
    }
    renderer.current = created;
    // Without preventDefault the context never restores; the page has to be reloaded either way.
    const onContextLost = (event: Event) => {
      event.preventDefault();
      setError(new AppError('viewer.contextLost'));
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    return () => {
      cancelAnimationFrame(frame.current);
      clearTimeout(timer.current);
      frame.current = 0;
      canvas.removeEventListener('webglcontextlost', onContextLost);
      created.dispose();
      renderer.current = null;
    };
  }, []);

  // Keep the backing store at the layout size times the device pixel ratio.
  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    const resize = () => {
      const width = Math.max(1, Math.round(host.clientWidth * devicePixelRatio));
      const height = Math.max(1, Math.round(host.clientHeight * devicePixelRatio));
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      if (autoFit.current) fit();
      else {
        publishView();
        scheduleDraw();
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    return () => observer.disconnect();
  }, [fit, publishView, scheduleDraw]);

  useEffect(() => {
    const active = renderer.current;
    const canvas = canvasRef.current;
    if (!active || !canvas) return;
    if (!source) return;
    try {
      active.setSource(source);
      setError(null);
      fit();
    } catch (e) {
      setError(e);
    }
  }, [source, fit]);

  useEffect(() => {
    hovered.current = pixel && readout?.(pixel.x, pixel.y) ? pixel : null;
    scheduleDraw();
  }, [pixel, readout, scheduleDraw]);

  // Redraw whenever what is drawn changes: the parameters here, the image through the effect below.
  useEffect(() => {
    scheduleDraw();
  }, [params, scheduleDraw]);

  // A passive listener cannot stop Ctrl+wheel from zooming the page, so bind it by hand.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      if (!source) return;
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const factor = Math.exp(-clamp(delta, -200, 200) * 0.002);
      zoomAt(event.clientX - rect.left, event.clientY - rect.top, clamp(view.current.zoom * factor, MIN_ZOOM, MAX_ZOOM));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [source, zoomAt]);

  useEffect(() => {
    api.current = {
      fit,
      bounds,
      position,
      follow,
      actual: () => {
        const canvas = canvasRef.current;
        if (canvas && source) zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1);
      },
    };
    return () => { api.current = null; };
  }, [api, bounds, fit, follow, position, source, zoomAt]);

  const point = (event: MouseEvent<HTMLCanvasElement> | PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { mx: event.clientX - rect.left, my: event.clientY - rect.top };
  };

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: view.current.x,
      originY: view.current.y,
      moved: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const current = view.current;
    const held = drag.current;
    if (held && held.pointerId === event.pointerId) {
      const dx = event.clientX - held.startX;
      const dy = event.clientY - held.startY;
      if (!held.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      held.moved = true;
      autoFit.current = false;
      current.x = held.originX + dx;
      current.y = held.originY + dy;
      scheduleDraw();
      publishView();
      return;
    }
    if (locked) return;
    const { mx, my } = point(event);
    const x = Math.floor((mx - current.x) / current.zoom);
    const y = Math.floor((my - current.y) / current.zoom);
    onPixel(readout?.(x, y) ? { x, y } : null);
  };

  const onPointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const held = drag.current;
    if (held?.pointerId !== event.pointerId) return;
    drag.current = null;
    if (event.type === 'pointerup' && !held.moved && readout) {
      const { mx, my } = point(event);
      const current = view.current;
      const x = Math.floor((mx - current.x) / current.zoom);
      const y = Math.floor((my - current.y) / current.zoom);
      if (readout(x, y)) onPixel({ x, y }, true);
    }
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  };

  const onPointerLeave = () => {
    if (!drag.current && !locked) onPixel(null);
  };

  // Double-clicking toggles between fitting the window and 100% around the pointer.
  const onDoubleClick = (event: MouseEvent<HTMLCanvasElement>) => {
    if (!source) return;
    if (!autoFit.current && view.current.zoom >= 1) {
      fit();
      publishView();
      return;
    }
    const { mx, my } = point(event);
    zoomAt(mx, my, view.current.zoom < 1 ? 1 : view.current.zoom * 2);
  };

  const message = error !== null ? errorText(i18n.locale, error) : notice ?? null;

  return (
    <>
      <canvas
        ref={canvasRef}
        className="stage-canvas" style={{ visibility: source && !message ? undefined : 'hidden' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerLeave}
        onDoubleClick={onDoubleClick}
      />
      {chrome && <div ref={outlineRef} className="pixel-outline" />}
      {message && <div className="stage-notice">{message}</div>}
      {chrome && source && !message && (
        <output className="zoom-chip" aria-label={i18n.t('viewer.zoom')}>{Number(zoomPercent.toFixed(1))}%</output>
      )}
    </>
  );
}
