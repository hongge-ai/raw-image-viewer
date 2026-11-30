import { useEffect, useRef } from 'react';
import { lineBytes } from '../core/layout';
import type { PixelPoint } from './Viewer';
import type { RawFormat } from '../core/types';

interface BitGroup {
  pixel: number | null;
  high: number;
  low: number;
}

function shortBytes(bits: number, msb: boolean, bigEndian: boolean): BitGroup[][] {
  const start = msb ? 16 - bits : 0;
  const end = start + bits - 1;
  return (bigEndian ? [8, 0] : [0, 8]).map(low => {
    const high = low + 7;
    const groups: BitGroup[] = [];
    if (end < high) groups.push({ pixel: null, high, low: Math.max(low, end + 1) });
    if (end >= low && start <= high) {
      groups.push({ pixel: 0, high: Math.min(high, end) - start, low: Math.max(low, start) - start });
    }
    if (start > low) groups.push({ pixel: null, high: Math.min(high, start - 1), low });
    return groups;
  });
}

function packedBytes(bits: number, pixels: number): BitGroup[][] {
  const sharedBits = bits - 8;
  const bytes: BitGroup[][] = Array.from({ length: pixels }, (_, pixel) => [{ pixel, high: bits - 1, low: sharedBits }]);
  for (let byte = 0; byte < Math.ceil(pixels * sharedBits / 8); byte++) {
    const groups: BitGroup[] = [];
    for (let bit = byte * 8 + 7; bit >= byte * 8;) {
      const pixel = Math.floor(bit / sharedBits);
      const end = Math.max(byte * 8, pixel * sharedBits);
      groups.push({ pixel: pixel < pixels ? pixel : null, high: bit % sharedBits, low: end % sharedBits });
      bit = end - 1;
    }
    bytes.push(groups);
  }
  return bytes;
}

function hex(value: number, digits = 2): string {
  return '0x' + value.toString(16).toUpperCase().padStart(digits, '0');
}

function selectedGroup(format: RawFormat, bytes?: Uint8Array, point?: PixelPoint | null) {
  const { storage, width, height } = format;
  if (!point || !bytes) return null;
  const { x, y } = point;
  if (x < 0 || x >= width || y < 0 || y >= height) return null;
  const storedBits = storage.kind === 'short' ? 16 : storage.kind === 'byte' ? 8 : storage.bits;
  const perGroup = storage.kind === 'packed' ? (storage.bits === 12 ? 2 : 4) : 1;
  const start = x - x % perGroup;
  const pixels = Math.min(perGroup, width - start);
  const count = Math.ceil(pixels * storedBits / 8);
  const offset = y * lineBytes(format) + start * storedBits / 8;
  if (offset + count > bytes.length) return null;
  return { pixels, offset, selected: x - start, values: bytes.subarray(offset, offset + count) };
}

function ByteRows({ bytes, values, selected }: { bytes: BitGroup[][]; values?: Uint8Array; selected?: number }) {
  return (
    <div className="byte-diagram">
      <table aria-label="文件字节与像素位对应关系">
        <thead><tr>
          <th scope="col">字节</th>
          {Array.from({ length: 8 }, (_, index) => <th scope="col" key={index}>{7 - index}</th>)}
        </tr></thead>
        <tbody>
          {bytes.map((groups, index) => (
            <tr key={index}>
              <th scope="row">B{index}{values && <strong className="byte-hex">{hex(values[index])}</strong>}</th>
              {groups.flatMap(({ pixel, high, low }) =>
                Array.from({ length: high - low + 1 }, (_, offset) => ({ pixel, bit: high - offset })),
              ).map(({ pixel, bit }, column) => {
                  return (
                    <td key={column} data-pixel={pixel ?? undefined} data-selected={pixel === selected || undefined}>
                      {values && <strong className="byte-value">{(values[index] >> (7 - column)) & 1}</strong>}
                      {pixel === null ? <span aria-label="填充位">—</span> : <>P{pixel}<sub>{bit}</sub></>}
                    </td>
                  );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StorageLayout({ format, bytes, lockedPixel }: { format: RawFormat; bytes?: Uint8Array; lockedPixel: PixelPoint | null }) {
  const { storage, align, bits } = format;
  const group = selectedGroup(format, bytes, lockedPixel);
  const hasSelection = group !== null;
  const live = { values: group?.values, selected: group?.selected };
  const word = group && storage.kind === 'short'
    ? storage.byteOrder === 'le'
      ? group.values[0] | (group.values[1] << 8)
      : (group.values[0] << 8) | group.values[1]
    : null;
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (hasSelection && details.current) details.current.open = true;
  }, [hasSelection, lockedPixel]);
  return (
    <details ref={details} className="advanced-settings storage-layout">
      <summary>查看排布</summary>
      <p className="hint">每格 1 位。表头是字节内位号，下标是像素位号。B0 最先读取，P0 是首个像素，横线表示填充位。</p>
      {group && lockedPixel ? (
        <p className="layout-selection" role="status">
          像素 ({lockedPixel.x}, {lockedPixel.y}) · P{group.selected}<br />
          {storage.kind === 'packed' ? '组起始偏移' : '像素起始偏移'} {hex(group.offset)}
        </p>
      ) : (
        <p className="hint">单击图像锁定像素，即可查看实际字节。</p>
      )}
      {storage.kind === 'byte' && (
        <ByteRows bytes={(group ? [0] : [0, 1]).map(pixel => [{ pixel, high: 7, low: 0 }])} {...live} />
      )}
      {storage.kind === 'short' && (
        <>
          <p className="hint">{storage.byteOrder === 'le' ? '小端 · 低字节先存' : '大端 · 高字节先存'} · {bits} 位有效{word !== null && <> · 容器值 {hex(word, 4)}</>}</p>
          {align === 'auto' && bits < 16 ? (
            <>
              <p className="hint">自动模式会根据样本推断显示量程。下面是当前有效位深的两种排布。</p>
              <div className="layout-variants">
                <div><span>MSB 高位对齐</span><ByteRows bytes={shortBytes(bits, true, storage.byteOrder === 'be')} {...live} /></div>
                <div><span>LSB 低位对齐</span><ByteRows bytes={shortBytes(bits, false, storage.byteOrder === 'be')} {...live} /></div>
              </div>
            </>
          ) : (
            <ByteRows bytes={shortBytes(bits, align === 'msb', storage.byteOrder === 'be')} {...live} />
          )}
        </>
      )}
      {storage.kind === 'packed' && (
        <>
          <p className="hint">当前解码器的一整组 · {storage.bits === 12 ? 2 : 4} 个像素。高 8 位各占一个字节，低 {storage.bits - 8} 位放在末尾的共享字节。</p>
          <ByteRows bytes={packedBytes(storage.bits, group?.pixels ?? (storage.bits === 12 ? 2 : 4))} {...live} />
        </>
      )}
    </details>
  );
}
