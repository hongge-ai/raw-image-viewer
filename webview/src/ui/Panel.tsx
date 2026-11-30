import type { PixelPoint } from './Viewer';
import { StorageLayout } from './StorageLayout';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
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

const TYPE_LABELS: Record<SampleType, string> = {
  mono: '单通道 MONO',
  bayer: '拜耳 BAYER',
  yuv444: 'YUV444',
  yuv420: 'YUV420',
  yuv422: 'YUV422',
};

const DEMOSAIC_LABELS = [
  ['gray', '灰度显示'],
  ['mosaic', '拜尔显示'],
  ['nearest', '临近插值'],
  ['bilinear', '双线性插值'],
  ['malvar', '清晰插值（Malvar）'],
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
  const [tab, setTab] = useState<'decode' | 'display'>('decode');
  const format = entry.format;
  const cfa = format?.cfa ?? null;
  const yuv = format ? isYuv(format) : false;
  const expected = format ? neededBytes(format) : null;
  const difference = expected === null ? null : entry.size - expected;
  const bytes = (value: number) => value.toLocaleString('zh-CN') + ' B';
  const two = (value: number) => value.toFixed(2);

  return (
    <aside className="panel" aria-label="图像检查">
      <div className="panel-tabs" role="group" aria-label="检查面板">
        <button aria-pressed={tab === 'decode'} onClick={() => setTab('decode')}>解码</button>
        <button aria-pressed={tab === 'display'} onClick={() => setTab('display')}>显示</button>
      </div>
      <section className="panel-section" hidden={tab !== 'decode'}>
        <div className="section-heading">
          <h3>读取参数</h3>
          {format && <button onClick={onReinterpret}>重新推断</button>}
        </div>
        {format ? (
          <>
            <p className="format-summary">{[
              format.width && format.height ? format.width + ' × ' + format.height : null,
              yuv ? format.yuv.order : cfa ?? '单通道',
              !yuv ? format.bits + ' bit' + (format.align === 'auto' ? '' : ' ' + format.align.toUpperCase()) : null,
            ].filter(Boolean).join(' / ')}</p>
            <div className="format-check">
              <span className="field-label">{entry.formatEdited ? '手动调整' : '根据文件名和大小推断'}</span>
              <dl>
                <dt>文件大小</dt><dd>{bytes(entry.size)}</dd>
                <dt>预计读取</dt><dd>{expected === null ? '待填写尺寸' : bytes(expected)}</dd>
              </dl>
              <p role="status" className={difference === 0 ? 'format-match' : 'format-warning'}>
                {difference === null ? '填写尺寸以校验'
                  : difference === 0 ? '字节数匹配'
                  : difference < 0 ? '数据不足 ' + bytes(-difference)
                  : '尾部剩余 ' + bytes(difference)}
              </p>
            </div>
            <div className="grid-2">
              <Field label="宽度">
                <NumberBox value={format.width} min={1} max={65535} onCommit={value => onFormat({ ...format, width: value })} />
              </Field>
              <Field label="高度">
                <NumberBox value={format.height} min={1} max={65535} onCommit={value => onFormat({ ...format, height: value })} />
              </Field>
            </div>
            {candidates.length > 0 && (
              <details className="advanced-settings">
                <summary>候选分辨率</summary>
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
            <Field label="类型">
              <select value={format.type} onChange={e => onFormat(withType(format, e.target.value as SampleType))}>
                {(Object.keys(TYPE_LABELS) as SampleType[]).map(type => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}
              </select>
            </Field>
            {cfa && (
              <Field label="拜耳相位">
                <select value={cfa} onChange={e => onFormat({ ...format, cfa: e.target.value as Cfa })}>
                  {CFA_PHASES.map(phase => <option key={phase} value={phase}>{phase}</option>)}
                </select>
              </Field>
            )}
            {!yuv ? (
              <>
                <Field label="存储方式">
                  <select value={storageValue(format.storage)} onChange={e => onFormat(withStorage(format, storageFrom(e.target.value)))}>
                    <option value="byte">8 位容器 · 每像素 1 字节</option>
                    <option value="short">16 位容器 · 每像素 2 字节</option>
                    <option value="packed10">MIPI RAW10 打包</option>
                    <option value="packed12">MIPI RAW12 打包</option>
                    <option value="packed14">MIPI RAW14 打包</option>
                  </select>
                </Field>
                {format.storage.kind !== 'packed' && (
                  <div className="grid-2">
                    <Field label="有效位深">
                      <select value={format.bits} onChange={e => onFormat(withBits(format, Number(e.target.value) as BitDepth))}>
                        {BIT_DEPTHS.map(bits => <option key={bits} value={bits}>{bits} 位</option>)}
                      </select>
                    </Field>
                    <Field label="位对齐">
                      <select value={format.align} onChange={e => onFormat({ ...format, align: e.target.value as Align })}>
                        <option value="auto">自动</option>
                        <option value="msb">靠左 MSB</option>
                        <option value="lsb">靠右 LSB</option>
                      </select>
                    </Field>
                  </div>
                )}
                <StorageLayout format={format} bytes={fileBytes} lockedPixel={lockedPixel} />
              </>
            ) : (
              <>
                <Field label="排列">
                  <select value={format.yuv.order} onChange={e => onFormat(withYuvOrder(format, e.target.value as YuvOrder))}>
                    {ordersFor(format.type).map(order => <option key={order} value={order}>{order}</option>)}
                  </select>
                </Field>
                <div className="grid-2">
                  <Field label="色彩矩阵">
                    <select value={format.yuv.matrix} onChange={e => onFormat({ ...format, yuv: { ...format.yuv, matrix: e.target.value as YuvMatrix } })}>
                      <option value="bt601">BT.601</option>
                      <option value="bt709">BT.709</option>
                    </select>
                  </Field>
                  <Field label="取值范围">
                    <select value={format.yuv.range} onChange={e => onFormat({ ...format, yuv: { ...format.yuv, range: e.target.value as YuvRange } })}>
                      <option value="limited">窄范围 16-235</option>
                      <option value="full">全范围 0-255</option>
                    </select>
                  </Field>
                </div>
              </>
            )}
            <details className="advanced-settings">
              <summary>高级读取设置</summary>
              {format.storage.kind === 'short' && (
                <Field label="字节序">
                  <select
                    value={format.storage.byteOrder}
                    onChange={e => onFormat(withStorage(format, { kind: 'short', byteOrder: e.target.value as 'le' | 'be' }))}
                  >
                    <option value="le">小端 LE</option>
                    <option value="be">大端 BE</option>
                  </select>
                </Field>
              )}
              <Field label="行对齐">
              <select value={format.lineAlign} onChange={e => onFormat({ ...format, lineAlign: Number(e.target.value) })}>
                {LINE_ALIGNS.map(align => <option key={align} value={align}>{align === 1 ? '紧凑（无填充）' : `每行对齐到 ${align} 字节`}</option>)}
              </select>
            </Field>
            </details>
            {!yuv && levels && (
              <div className="grid-2">
                <Field label="黑电平">
                  <NumberBox value={levels.black} min={0} max={levels.white - 1} onCommit={value => onLevels(value, levels.white)} />
                </Field>
                <Field label="白电平">
                  <NumberBox value={levels.white} min={levels.black + 1} max={Math.max(levels.black + 1, entryLevelsMax(format))} onCommit={value => onLevels(levels.black, value)} />
                </Field>
              </div>
            )}
            <div className="row">
              {entry.levelsOverride && <button onClick={onLevelsAuto}>恢复自动量程</button>}

            </div>
            {levels && <p className="hint">{levels.note}</p>}
            {!entry.formatEdited && entry.notes.map(note => <p className="hint" key={note}>{note}</p>)}
          </>
        ) : (
          <p className="hint">标准图片，由浏览器直接解码</p>
        )}
      </section>

      <div hidden={tab !== 'display'}>
      {histogram}
      <section className="panel-section">
        <h3>显示</h3>
        {cfa && (
          <Field label="显示类型">
            <select value={display.demosaic} onChange={e => onDisplay({ demosaic: e.target.value as DisplayParams['demosaic'] })}>
              {DEMOSAIC_LABELS.map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
            </select>
          </Field>
        )}
        <Slider
          label="曝光"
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
              自动白平衡
            </label>
            <Slider label="白平衡 R" value={wb[0]} min={0.1} max={4} step={0.01} format={two} onChange={value => onDisplay({ wbAuto: false, wb: [value, wb[1], wb[2]] })} />
            <Slider label="白平衡 G" value={wb[1]} min={0.1} max={4} step={0.01} format={two} onChange={value => onDisplay({ wbAuto: false, wb: [wb[0], value, wb[2]] })} />
            <Slider label="白平衡 B" value={wb[2]} min={0.1} max={4} step={0.01} format={two} onChange={value => onDisplay({ wbAuto: false, wb: [wb[0], wb[1], value] })} />
            <div className="row">
              <button onClick={() => onDisplay({ wbAuto: false, wb: [1, 1, 1] })}>白平衡复位</button>
            </div>
          </>
        )}
        <Field label="伪彩">
          <select value={display.palette} onChange={e => onDisplay({ palette: Number(e.target.value) })}>
            <option value={-1}>无</option>
            {PALETTES.map((palette, index) => <option key={palette.id} value={index}>{palette.label}</option>)}
          </select>
        </Field>
        {!yuv && format && (
          <label className="check">
            <input type="checkbox" checked={display.clip} onChange={e => onDisplay({ clip: e.target.checked })} />
            过曝 / 欠曝高亮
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
