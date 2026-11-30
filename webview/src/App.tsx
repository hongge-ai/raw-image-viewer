import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { isYuv } from './core/layout';
import { classify, interpretRaw } from './core/parseName';
import { DEFAULT_DISPLAY } from './core/types';
import { entriesToRelease } from './core/retention';
import type { DisplayParams, RawFormat } from './core/types';
import type { FileEntry, Loaded } from './fileEntry';
import { setAppLocale, useI18n } from './i18nContext';
import { collectDroppedFiles } from './ui/droppedFiles';
import { FileList } from './ui/FileList';
import { Histogram } from './ui/Histogram';
import { Panel } from './ui/Panel';
import { useFrame } from './ui/useFrame';
import { Viewer } from './ui/Viewer';
import type { PixelPoint, ViewerApi, ViewPosition } from './ui/Viewer';
import { onHostInit, vscode } from './vscode';
import type { HostInit } from './vscode';

const byName = (a: FileEntry, b: FileEntry) => a.name.localeCompare(b.name, undefined, { numeric: true });

/** Recently shown files kept decoded beyond the two on screen. */
const KEEP_RECENT = 3;

const nextId = (() => {
  let counter = 0;
  return () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;
})();

/** Decode a standard image for display and keep its pixels for the readout. */
async function decodeImage(blob: Blob): Promise<Loaded> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.drawImage(bitmap, 0, 0);
  const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
  return { bitmap, rgba: data, width: bitmap.width, height: bitmap.height };
}

/** The file's bytes, from the browser picker or from the host's webview URI. */
async function readBytes(entry: FileEntry): Promise<Uint8Array> {
  if (entry.uri) {
    const response = await fetch(entry.uri);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }
  return new Uint8Array(await entry.file!.arrayBuffer());
}

/** The same file as a blob, for the browser's own image decoder. */
async function readBlob(entry: FileEntry): Promise<Blob> {
  if (entry.uri) {
    const response = await fetch(entry.uri);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.blob();
  }
  return entry.file!;
}

/** Inside VS Code the editor supplies the file; the browser pickers stay hidden. */
const inHost = vscode !== null;

/** Turn one file name and size into an entry, interpreting RAW parameters from the name. */
function makeEntry(name: string, size: number, source: { file?: File; uri?: string }): FileEntry {
  const entry: FileEntry = { id: nextId(), name, size, kind: classify(name), ...source, notes: [] };
  if (entry.kind === 'raw') {
    const { format, notes } = interpretRaw(name, size);
    entry.format = format;
    entry.notes = notes;
  }
  return entry;
}

export default function App() {
  const { t } = useI18n();
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('raw-viewer-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('raw-viewer-theme', theme);
    } catch {
      // The theme still works when browser storage is unavailable.
    }
  }, [theme]);

  const [files, setFiles] = useState<FileEntry[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [display, setDisplay] = useState<DisplayParams>(DEFAULT_DISPLAY);
  const [dropping, setDropping] = useState(false);
  const [referenceId, setReferenceId] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const linkedPosition = useRef<ViewPosition | null>(null);
  const [side, setSide] = useState<'files' | 'panel' | null>(null);
  const [filesHidden, setFilesHidden] = useState(false);
  const [panelHidden, setPanelHidden] = useState(false);
  const [pixel, setPixel] = useState<PixelPoint | null>(null);
  const [locked, setLocked] = useState(false);
  const referenceApi = useRef<ViewerApi | null>(null);
  const viewerApi = useRef<ViewerApi | null>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const folderPicker = useRef<HTMLInputElement>(null);
  const loading = useRef(new Set<string>());
  /** File ids in the order they were last shown, most recent first. */
  const useOrder = useRef<string[]>([]);

  const current = files.find(entry => entry.id === currentId) ?? null;
  const frame = useFrame(current, display);
  const reference = files.find(entry => entry.id === referenceId) ?? null;
  const comparison = useFrame(reference, display);

  const inspect = (point: PixelPoint | null, pin = false) => {
    setPixel(previous => previous?.x === point?.x && previous?.y === point?.y ? previous : point);
    if (pin) setLocked(true);
  };

  const select = useCallback((id: string) => {
    if (id === referenceId) return;
    setCurrentId(id);
    if (!linked) {
      setPixel(null);
      setLocked(false);
    }
    setSide(null);
  }, [referenceId, linked]);

  const fitViews = useCallback(() => {
    linkedPosition.current = null;
    setLinked(false);
    viewerApi.current?.fit();
    referenceApi.current?.fit();
  }, []);

  const syncViews = useCallback((requested: ViewPosition) => {
    const primary = viewerApi.current;
    const secondary = referenceApi.current;
    const overlap = (zoom: number) => {
      const a = primary?.bounds(zoom);
      const b = secondary?.bounds(zoom);
      if (!a || !b) return a ?? b;
      return {
        left: Math.max(a.left, b.left), right: Math.min(a.right, b.right),
        top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom),
      };
    };
    const overlaps = (zoom: number) => {
      const b = overlap(zoom);
      return !b || (b.left <= b.right && b.top <= b.bottom);
    };
    let { zoom } = requested;
    if (!overlaps(zoom)) {
      // Different image sizes can require a closer shared zoom before both
      // previews can show the same center without overscrolling.
      let low = zoom;
      let high = zoom * 2;
      while (!overlaps(high)) high *= 2;
      for (let i = 0; i < 28; i++) {
        const mid = (low + high) / 2;
        if (overlaps(mid)) high = mid;
        else low = mid;
      }
      zoom = high;
    }
    const b = overlap(zoom);
    if (!b) return;
    const position = {
      zoom,
      x: Math.min(b.right, Math.max(b.left, requested.x)),
      y: Math.min(b.bottom, Math.max(b.top, requested.y)),
    };
    linkedPosition.current = position;
    primary?.follow(position);
    secondary?.follow(position);
  }, []);

  const navigate = (position: ViewPosition) => {
    if (linked) syncViews(position);
  };

  const linkViews = () => {
    linkedPosition.current = viewerApi.current?.position() ?? referenceApi.current?.position() ?? null;
    setLinked(true);
  };

  useEffect(() => {
    if (!linked || !referenceId) return;
    const position = linkedPosition.current ?? viewerApi.current?.position() ?? referenceApi.current?.position();
    if (position) syncViews(position);
  }, [linked, referenceId, frame.source, comparison.source, syncViews]);

  const toggleComparison = () => {
    if (reference) {
      setReferenceId(null);
      setLinked(false);
      linkedPosition.current = null;
    }
    else {
      const next = files.find(entry => entry.id !== currentId);
      if (next) setReferenceId(next.id);
    }
    setPixel(null);
    setLocked(false);
  };

  const patchEntry = useCallback((id: string, patch: Partial<FileEntry>) => {
    setFiles(previous => previous.map(entry => (entry.id === id ? { ...entry, ...patch } : entry)));
  }, []);

  const addFiles = useCallback((list: FileList | File[]) => {
    const added = Array.from(list).map(file => makeEntry(file.name, file.size, { file }));
    if (!added.length) return;
    const key = (entry: FileEntry) => `${entry.name}|${entry.size}`;
    setFiles(previous => {
      const known = new Set(previous.map(key));
      return [...previous, ...added.filter(entry => !known.has(key(entry)))].sort(byName);
    });
  }, []);

  // The host lists the document's folder along with the document itself.
  const addHostFolder = useCallback((init: HostInit) => {
    setAppLocale(init.locale);
    const entries = init.siblings.map(file => makeEntry(file.name, file.size, { uri: file.uri }));
    if (!entries.length) entries.push(makeEntry(init.fileName, init.size, { uri: init.uri }));
    // A new folder means new ids; the old ones would only grow the recent list.
    useOrder.current = [];
    setFiles(entries.sort(byName));
    // The file the editor was opened with is the one to show.
    const opened = entries.find(entry => entry.name === init.fileName);
    setCurrentId(opened?.id ?? entries[0]?.id ?? null);
  }, []);

  useEffect(() => onHostInit(init => addHostFolder(init)), [addHostFolder]);

  // The first file in list order is shown until the user picks another.
  useEffect(() => {
    if (!currentId && files.length) setCurrentId(files[0].id);
  }, [files, currentId]);

  // Read a file the first time it becomes current.
  useEffect(() => {
    for (const entry of [current, reference]) {
      if (!entry || entry.loaded || entry.error || loading.current.has(entry.id)) continue;
    loading.current.add(entry.id);
    (async () => {
      try {
        const loaded = entry.kind === 'image'
          ? await decodeImage(await readBlob(entry))
          : { bytes: await readBytes(entry) };
        patchEntry(entry.id, { loaded });
      } catch (e) {
        patchEntry(entry.id, { error: `${t('files.readFailed')}: ${e instanceof Error ? e.message : String(e)}` });
      } finally {
        loading.current.delete(entry.id);
      }
    })();
    }
  }, [current, reference, patchEntry, t]);

  // Files are shown in the order they were looked at, so the retention below
  // keeps the ones the user is most likely to return to.
  useEffect(() => {
    const recent = useOrder.current.filter(id => id !== currentId && id !== referenceId);
    useOrder.current = [currentId, referenceId, ...recent].filter((id): id is string => id !== null);
  }, [currentId, referenceId]);

  // A folder of 4K frames does not fit in memory, so older files let go of
  // their bytes. Switching back re-reads them through the normal path.
  useEffect(() => {
    const loadedIds = files.filter(entry => entry.loaded).map(entry => entry.id);
    if (!loadedIds.length) return;
    const pinned = [currentId, referenceId].filter((id): id is string => id !== null);
    const stale = new Set(entriesToRelease(loadedIds, useOrder.current, pinned, KEEP_RECENT));
    if (!stale.size) return;
    for (const entry of files) {
      if (stale.has(entry.id)) entry.loaded?.bitmap?.close();
    }
    setFiles(previous => previous.map(entry => (stale.has(entry.id) ? { ...entry, loaded: undefined } : entry)));
  }, [files, currentId, referenceId]);

  // Arrow keys walk the file list; F fits the image, as in most viewers.
  useEffect(() => {
    const step = (offset: number) => {
      const index = files.findIndex(entry => entry.id === currentId);
      let next = index + offset;
      if (referenceId && files[next]?.id === referenceId) next += offset;
      if (files[next]) select(files[next].id);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(target.tagName)) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        step(1);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        step(-1);
      } else if (event.key === 'f' || event.key === 'F' || event.key === 'Enter') {
        fitViews();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [files, currentId, referenceId, select, fitViews]);

  // React has no typed attribute for folder picking, so the property is set on the element.
  useEffect(() => {
    if (folderPicker.current) folderPicker.current.webkitdirectory = true;
  }, []);

  const onLoadExamples = import.meta.env.DEV
    ? async () => {
      const { loadExamples } = await import('./dev/examples');
      addFiles(await loadExamples());
    }
    : undefined;

  const changeFormat = (next: RawFormat) => {
    if (!current) return;
    // The automatic range depends on the format, so a manual range no longer applies.
    patchEntry(current.id, { format: next, formatEdited: true, levelsOverride: undefined });
  };

  const changeLevels = (black: number, white: number) => {
    if (current && white > black) patchEntry(current.id, { levelsOverride: { black, white } });
  };

  const reinterpret = () => {
    if (!current) return;
    const { format, notes } = interpretRaw(current.name, current.size);
    patchEntry(current.id, { format, notes, formatEdited: false, levelsOverride: undefined });
  };

  const message = current?.error
    ?? frame.error
    ?? (current ? (current.loaded ? null : t('app.reading')) : null);

  const primarySample = pixel && frame.readout?.(pixel.x, pixel.y);
  const referenceSample = pixel && comparison.readout?.(pixel.x, pixel.y);
  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files');

  return (
    <div
      onKeyDown={event => { if (event.key === 'Escape') setSide(null); }}
      className={`app inspection-workspace ${filesHidden || !current ? 'files-hidden' : ''} ${panelHidden || !current ? 'panel-hidden' : ''}`}
      data-theme={theme}
      data-side={side ?? undefined}
      onDragEnter={event => {
        if (inHost || !hasFiles(event)) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragOver={event => {
        if (!inHost && hasFiles(event)) event.preventDefault();
      }}
      onDragLeave={event => {
        if (inHost) return;
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={async event => {
        event.preventDefault();
        setDropping(false);
        if (inHost) return;
        addFiles(await collectDroppedFiles(event.dataTransfer));
      }}
    >
      <header className="workspace-bar">
        <div className="workspace-brand"><span aria-hidden="true" className="workspace-mark" />{t('app.brand')}</div>
        <button className="primary-button" hidden={!current || inHost} onClick={() => filePicker.current?.click()}>{t('app.openFiles')}</button>
        <button className="wide-toggle" aria-controls="workspace-files" aria-expanded={!!current && !filesHidden} disabled={!current} onClick={() => setFilesHidden(!filesHidden)}>{t('app.files')}</button>
        <button className="narrow-toggle" aria-controls="workspace-files" aria-expanded={side === 'files'} onClick={() => setSide(side === 'files' ? null : 'files')}>{t('app.files')}</button>
        <div className="workspace-filename" />
        <div className="workspace-tools">
          <button aria-pressed={!!reference} disabled={files.length < 2} onClick={toggleComparison}>{t('app.compare')}</button>
          {!reference && <button disabled={!frame.source} onClick={fitViews}>{t('app.fit')}</button>}
          <button disabled={!frame.source && !comparison.source} onClick={() => {
            viewerApi.current?.actual();
            if (!linked || !frame.source) referenceApi.current?.actual();
          }}>1:1</button>
        </div>
        <button className="wide-toggle" aria-controls="workspace-panel" aria-expanded={!!current && !panelHidden} disabled={!current} onClick={() => setPanelHidden(!panelHidden)}>{t('app.inspect')}</button>
        <button className="narrow-toggle" aria-controls="workspace-panel" aria-expanded={side === 'panel'} disabled={!current} onClick={() => setSide(side === 'panel' ? null : 'panel')}>{t('app.inspect')}</button>
        <button className="theme-toggle" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
          {t(theme === 'light' ? 'app.dark' : 'app.light')}
        </button>
      </header>
      <div className="workspace-files" id="workspace-files">
      <FileList
        files={files}
        currentId={currentId}
        referenceId={referenceId}
        onSelect={select}
        onOpenFolder={inHost ? undefined : () => folderPicker.current?.click()}
        onLoadExamples={current ? onLoadExamples : undefined}
      />
      </div>
      <main className="workspace-main" style={reference ? { gridTemplateRows: "auto minmax(0, 1fr) auto" } : undefined}>
        {reference && <div className="comparison-tools" role="group" aria-label={t('viewer.compareMode')}>
          <button aria-pressed={!linked} onClick={fitViews}>{t('viewer.fitEach')}</button>
          <button aria-pressed={linked} onClick={linkViews}>{t('viewer.linkViews')}</button>
        </div>}
        <div className={reference ? 'workspace-views comparing' : 'workspace-views'}>
          <div className="view-pane">
            {reference && <div className="view-label" title={current?.name}>{t('viewer.a')} <span>{current?.name}</span></div>}
            <div className="stage-cell">
              <Viewer source={frame.source} params={frame.params} readout={frame.readout} notice={message} api={viewerApi}
                pixel={pixel} locked={locked} onPixel={inspect} onNavigate={navigate} />
        {!current && (
          <div className="stage-open">
            <h1>{t('app.emptyTitle')}</h1>
            {inHost ? (
              <span>{t('app.emptyHost')}</span>
            ) : (
              <>
                <button className="primary-button" onClick={() => filePicker.current?.click()}>{t('app.openFiles')}</button>
                <button onClick={() => folderPicker.current?.click()}>{t('app.openFolder')}</button>
                <span>{t('app.dropHint')}</span>
              </>
            )}
            {onLoadExamples && <button className="example-link" onClick={onLoadExamples}>{t('app.trySamples')}</button>}
          </div>
        )}
            </div>
          </div>
          {reference && (
            <div className="view-pane">
              <label className="view-label">{t('viewer.b')}
                <select aria-label={t('viewer.referenceImage')} value={reference.id} onChange={event => setReferenceId(event.target.value)}>
                  {files.filter(entry => entry.id !== currentId).map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                </select>
              </label>
              <div className="stage-cell">
                <Viewer source={comparison.source} params={comparison.params} readout={comparison.readout} api={referenceApi}
                  notice={reference.error ?? comparison.error ?? (reference.loaded ? null : t('app.reading'))}
                  pixel={pixel} locked={locked} onPixel={inspect} onNavigate={navigate} />
              </div>
            </div>
          )}
        </div>
        <div className="pixel-bar" aria-label={t('viewer.pixelInspect')}>
          <span>{pixel ? t(locked ? 'viewer.locked' : 'viewer.pixel') : current ? t('viewer.pixelHint') : t('viewer.waiting')}</span>
          {pixel && <output className="pixel-coordinate">{pixel.x}, {pixel.y}</output>}
          {pixel && <div className="pixel-samples">
            <code>{reference && <b>A</b>}{primarySample ?? t('viewer.outOfBounds')}</code>
            {reference && <code><b>B</b>{referenceSample ?? t('viewer.outOfBounds')}</code>}
          </div>}
          {locked && <button onClick={() => { setLocked(false); setPixel(null); }}>{t('viewer.unlock')}</button>}
        </div>
      </main>
      <div className="workspace-panel" id="workspace-panel">
      {current
        ? (
          <Panel
            entry={current}
            bytes={frame.slice?.bytes}
            lockedPixel={locked ? pixel : null}
            histogram={frame.slice && current.format && (
              <Histogram slice={frame.slice} width={current.format.width} height={current.format.height} yuv={isYuv(current.format)} />
            )}
            levels={frame.levels}
            wb={frame.wb}
            candidates={frame.candidates}
            display={display}
            onFormat={changeFormat}
            onLevels={changeLevels}
            onLevelsAuto={() => current && patchEntry(current.id, { levelsOverride: undefined })}
            onReinterpret={reinterpret}
            onDisplay={patch => setDisplay(previous => ({ ...previous, ...patch }))}
          />
        )
        : null}
      </div>
      {side && <button className="drawer-backdrop" aria-label={t('app.closeDrawer')} onClick={() => setSide(null)} />}
      <input
        ref={filePicker}
        type="file"
        multiple
        hidden
        onChange={event => {
          if (event.target.files) addFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <input
        ref={folderPicker}
        type="file"
        multiple
        hidden
        onChange={event => {
          if (event.target.files) addFiles(event.target.files);
          event.target.value = '';
        }}
      />
      {dropping && <div className="drop-overlay">{t('app.dropOverlay')}</div>}
    </div>
  );
}
