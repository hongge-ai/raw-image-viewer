import type { PixelPoint } from './Viewer';
import { StorageLayout } from './StorageLayout';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18nContext';
import type { Levels } from '../core/analyze';
import { withBits, withStorage, withType, withYuvOrder } from '../core/formats';
import { isYuv, neededBytes, ordersFor } from '../core/layout';
import { BIT_DEPTHS, CFA_PHASES, LINE_ALIGNS } from '../core/types';
import type {
  Align, BitDepth, Cfa, DisplayParams, PackedBits, RawFormat, SampleType, Storage, YuvMatrix, YuvOrder, YuvRange,
} from '../core/types';
import { PALETTES } from '../engine/palettes';
import type { FileEntry } from '../fileEntry';

interface Props {
  bytes?: Uint8Array;
  lockedPixel: PixelPoint | null;
  entry: FileEntry;
  histogram: ReactNode;
  levels: Levels | null;
  /** White-balance gains in effect, whether automatic or manual. */
  wb: readonly [number, number, number];
  /** Resolutions that account for the file's size under the current format. */
  candidates: readonly [number, number][];
  display: DisplayParams;
  onFormat(next: RawFormat): void;
  onLevels(black: number, white: number): void;
  onLevelsAuto(): void;
  onReinterpret(): void;
  onDisplay(patch: Partial<DisplayParams>): void;
}

/** YUV layouts read the same in every language, so only mono and Bayer need a message. */
function typeLabel(type: SampleType, t: (key: string) => string): string {
  if (type === 'mono') return t('panel.typeMono');
  if (type === 'bayer') return t('panel.typeBayer');
  return type.toUpperCase();
}

const DEMOSAIC_KEYS = [
  ['gray', 'display.gray'],
  ['mosaic', 'display.mosaic'],
  ['nearest', 'display.nearest'],
  ['bilinear', 'display.bilinear'],
  ['malvar', 'display.malvar'],
] as const;

/** The panel's one select for storage covers the byte widths and the three MIPI packings. */
function storageValue(storage: Storage): string {
  return storage.kind === 'byte' ? 'byte' : storage.kind === 'short' ? 'short' : `packed${storage.bits}`;
}

function storageFrom(value: string): Storage {
  if (value === 'byte') return { kind: 'byte' };
  if (value === 'short') return { kind: 'short', byteOrder: 'le' };
  return { kind: 'packed', bits: Number(value.slice(6)) as PackedBits };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

/** A number box that commits only on blur or Enter, so half-typed numbers never reach the renderer. */
function NumberBox({ value, min, max, disabled, onCommit }: {
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onCommit: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const parsed = Number(text);
    if (text.trim() !== '' && Number.isFinite(parsed)) {
      const next = Math.min(max, Math.max(min, Math.round(parsed)));
      if (next !== value) onCommit(next);
      setText(String(next));
    } else {
      setText(String(value));
    }
  };
  return (
    <input
      type="number"
      min={min}
      max={max}
      step={1}
      disabled={disabled}
      value={text}
      onChange={e => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function Slider({ label, value, min, max, step, format, onChange }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
        <output aria-hidden="true">{format(value)}</output>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} />
    </div>
  );
}

export function Panel({
  entry, bytes: fileBytes, lockedPixel, histogram, levels, wb, candidates, display, onFormat, onLevels, onLevelsAuto, onReinterpret, onDisplay,
}: Props) {
  const { t, tag, notes } = useI18n();
  const [tab, setTab] = useState<'decode' | 'display'>('decode');
  const format = entry.format;
  const cfa = format?.cfa ?? null;
  const yuv = format ? isYuv(format) : false;
  const expected = format ? neededBytes(format) : null;
  const difference = expected === null ? null : entry.size - expected;
  const bytes = (value: number) => value.toLocaleString(tag) + ' B';
  const two = (value: number) => value.toFixed(2);

  return (
    <aside className="panel" aria-label={t('panel.inspectRegion')}>
      <div className="panel-tabs" role="group" aria-label={t('panel.tabs')}>
        <button aria-pressed={tab === 'decode'} onClick={() => setTab('decode')}>{t('panel.decode')}</button>
        <button aria-pressed={tab === 'display'} onClick={() => setTab('display')}>{t('panel.display')}</button>
      </div>
      <section className="panel-section" hidden={tab !== 'decode'}>
        <div className="section-heading">
          <h3>{t('panel.readParams')}</h3>
          {format && <button onClick={onReinterpret}>{t('panel.reinterpret')}</button>}
        </div>
        {format ? (
          <>
            <p className="format-summary">{[
              format.width && format.height ? format.width + ' × ' + format.height : null,
              yuv ? format.yuv.order : cfa ?? t('files.mono'),
              !yuv ? format.bits + ' bit' + (format.align === 'auto' ? '' : ' ' + format.align.toUpperCase()) : null,
            ].filter(Boolean).join(' / ')}</p>
            <div className="format-check">
              <span className="field-label">{t(entry.formatEdited ? 'panel.manual' : 'panel.inferred')}</span>
              <dl>
                <dt>{t('panel.fileSize')}</dt><dd>{bytes(entry.size)}</dd>
                <dt>{t('panel.expected')}</dt><dd>{expected === null ? t('panel.pendingSize') : bytes(expected)}</dd>
              </dl>
              <p role="status" className={difference === 0 ? 'format-match' : 'format-warning'}>
                {difference === null ? t('panel.checkHint')
                  : difference === 0 ? t('panel.bytesMatch')
                  : difference < 0 ? t('panel.bytesShort', { bytes: bytes(-difference) })
                  : t('panel.bytesTrailing', { bytes: bytes(difference) })}
              </p>
            </div>
            <div className="grid-2">
              <Field label={t('panel.width')}>
                <NumberBox value={format.width} min={1} max={65535} onCommit={value => onFormat({ ...format, width: value })} />
              </Field>
              <Field label={t('panel.height')}>
                <NumberBox value={format.height} min={1} max={65535} onCommit={value => onFormat({ ...format, height: value })} />
              </Field>
            </div>
            {candidates.length > 0 && (
              <details className="advanced-settings">
                <summary>{t('panel.candidates')}</summary>
                <div className="chips">
                  {candidates.map(([width, height]) => {
                    const active = width === format.width && height === format.height;
                    return (
                      <button
                        key={`${width}x${height}`}
                        className={active ? 'chip active' : 'chip'}
                        onClick={() => onFormat({ ...format, width, height })}
                      >
                        {width}×{height}
                      </button>
                    );
                  })}
                </div>
              </details>
            )}
            <Field label={t('panel.type')}>
              <select value={format.type} onChange={e => onFormat(withType(format, e.target.value as SampleType))}>
                {(['mono', 'bayer', 'yuv444', 'yuv420', 'yuv422'] as SampleType[]).map(type => (
                  <option key={type} value={type}>{typeLabel(type, t)}</option>
                ))}
              </select>
            </Field>
            {cfa && (
              <Field label={t('panel.cfa')}>
                <select value={cfa} onChange={e => onFormat({ ...format, cfa: e.target.value as Cfa })}>
                  {CFA_PHASES.map(phase => <option key={phase} value={phase}>{phase}</option>)}
                </select>
              </Field>
            )}
            {!yuv ? (
              <>
                <Field label={t('panel.storage')}>
                  <select value={storageValue(format.storage)} onChange={e => onFormat(withStorage(format, storageFrom(e.target.value)))}>
                    <option value="byte">{t('panel.storageByte')}</option>
                    <option value="short">{t('panel.storageShort')}</option>
                    <option value="packed10">{t('panel.storagePacked', { bits: 10 })}</option>
                    <option value="packed12">{t('panel.storagePacked', { bits: 12 })}</option>
                    <option value="packed14">{t('panel.storagePacked', { bits: 14 })}</option>
                  </select>
                </Field>
                {format.storage.kind !== 'packed' && (
                  <div className="grid-2">
                    <Field label={t('panel.bits')}>
                      <select value={format.bits} onChange={e => onFormat(withBits(format, Number(e.target.value) as BitDepth))}>
                        {BIT_DEPTHS.map(bits => <option key={bits} value={bits}>{t('panel.bitsValue', { bits })}</option>)}
                      </select>
                    </Field>
                    <Field label={t('panel.align')}>
                      <select value={format.align} onChange={e => onFormat({ ...format, align: e.target.value as Align })}>
                        <option value="auto">{t('panel.alignAuto')}</option>
                        <option value="msb">{t('panel.alignMsb')}</option>
                        <option value="lsb">{t('panel.alignLsb')}</option>
                      </select>
                    </Field>
                  </div>
                )}
                <StorageLayout format={format} bytes={fileBytes} lockedPixel={lockedPixel} />
              </>
            ) : (
              <>
                <Field label={t('panel.yuvOrder')}>
                  <select value={format.yuv.order} onChange={e => onFormat(withYuvOrder(format, e.target.value as YuvOrder))}>
                    {ordersFor(format.type).map(order => <option key={order} value={order}>{order}</option>)}
                  </select>
                </Field>
                <div className="grid-2">
                  <Field label={t('panel.matrix')}>
                    <select value={format.yuv.matrix} onChange={e => onFormat({ ...format, yuv: { ...format.yuv, matrix: e.target.value as YuvMatrix } })}>
                      <option value="bt601">BT.601</option>
                      <option value="bt709">BT.709</option>
                    </select>
                  </Field>
                  <Field label={t('panel.range')}>
                    <select value={format.yuv.range} onChange={e => onFormat({ ...format, yuv: { ...format.yuv, range: e.target.value as YuvRange } })}>
                      <option value="limited">{t('panel.rangeLimited')}</option>
                      <option value="full">{t('panel.rangeFull')}</option>
                    </select>
                  </Field>
                </div>
              </>
            )}
            <details className="advanced-settings">
              <summary>{t('panel.advanced')}</summary>
              {format.storage.kind === 'short' && (
                <Field label={t('panel.byteOrder')}>
                  <select
                    value={format.storage.byteOrder}
                    onChange={e => onFormat(withStorage(format, { kind: 'short', byteOrder: e.target.value as 'le' | 'be' }))}
                  >
                    <option value="le">{t('panel.littleEndian')}</option>
                    <option value="be">{t('panel.bigEndian')}</option>
                  </select>
                </Field>
              )}
              <Field label={t('panel.lineAlign')}>
              <select value={format.lineAlign} onChange={e => onFormat({ ...format, lineAlign: Number(e.target.value) })}>
                {LINE_ALIGNS.map(align => <option key={align} value={align}>{align === 1 ? t('panel.lineAlignTight') : t('panel.lineAlignBytes', { bytes: align })}</option>)}
              </select>
            </Field>
            </details>
            {!yuv && levels && (
              <div className="grid-2">
                <Field label={t('panel.black')}>
                  <NumberBox value={levels.black} min={0} max={levels.white - 1} onCommit={value => onLevels(value, levels.white)} />
                </Field>
                <Field label={t('panel.white')}>
                  <NumberBox value={levels.white} min={levels.black + 1} max={Math.max(levels.black + 1, entryLevelsMax(format))} onCommit={value => onLevels(levels.black, value)} />
                </Field>
              </div>
            )}
            <div className="row">
              {entry.levelsOverride && <button onClick={onLevelsAuto}>{t('panel.autoLevels')}</button>}

            </div>
            {levels && <p className="hint">{notes(levels.note)}</p>}
            {!entry.formatEdited && entry.notes.map(note => <p className="hint" key={note.key}>{notes([note])}</p>)}
          </>
        ) : (
          <p className="hint">{t('panel.standardImage')}</p>
        )}
      </section>

      <div hidden={tab !== 'display'}>
      {histogram}
      <section className="panel-section">
        <h3>{t('display.heading')}</h3>
        {cfa && (
          <Field label={t('display.demosaicMode')}>
            <select value={display.demosaic} onChange={e => onDisplay({ demosaic: e.target.value as DisplayParams['demosaic'] })}>
              {DEMOSAIC_KEYS.map(([mode, key]) => <option key={mode} value={mode}>{t(key)}</option>)}
            </select>
          </Field>
        )}
        <Slider
          label={t('display.exposure')}
          value={display.ev}
          min={-4}
          max={4}
          step={0.05}
          format={value => `${value >= 0 ? '+' : ''}${two(value)} EV`}
          onChange={value => onDisplay({ ev: value })}
        />
        {!yuv && format && (
          <Slider label="Gamma" value={display.gamma} min={1} max={3} step={0.05} format={two} onChange={value => onDisplay({ gamma: value })} />
        )}
        {cfa && (
          <>
            <label className="check">
              <input type="checkbox" checked={display.wbAuto} onChange={e => onDisplay({ wbAuto: e.target.checked })} />
              {t('display.wbAuto')}
            </label>
            <Slider label={t('display.wbR')} value={wb[0]} min={0.1} max={4} step={0.01} format={two} onChange={value => onDisplay({ wbAuto: false, wb: [value, wb[1], wb[2]] })} />
            <Slider label={t('display.wbG')} value={wb[1]} min={0.1} max={4} step={0.01} format={two} onChange={value => onDisplay({ wbAuto: false, wb: [wb[0], value, wb[2]] })} />
            <Slider label={t('display.wbB')} value={wb[2]} min={0.1} max={4} step={0.01} format={two} onChange={value => onDisplay({ wbAuto: false, wb: [wb[0], wb[1], value] })} />
            <div className="row">
              <button onClick={() => onDisplay({ wbAuto: false, wb: [1, 1, 1] })}>{t('display.wbReset')}</button>
            </div>
          </>
        )}
        <Field label={t('display.palette')}>
          <select value={display.palette} onChange={e => onDisplay({ palette: Number(e.target.value) })}>
            <option value={-1}>{t('display.paletteNone')}</option>
            {PALETTES.map((palette, index) => <option key={palette.id} value={index}>{t(palette.labelKey)}</option>)}
          </select>
        </Field>
        {!yuv && format && (
          <label className="check">
            <input type="checkbox" checked={display.clip} onChange={e => onDisplay({ clip: e.target.checked })} />
            {t('display.clip')}
          </label>
        )}
      </section>
      </div>
    </aside>
  );
}

/** Largest value the storage can hold, the upper limit of the white level. */
function entryLevelsMax(format: RawFormat): number {
  if (format.storage.kind === 'byte') return 255;
  return format.storage.kind === 'packed' ? (1 << format.storage.bits) - 1 : 65535;
}
