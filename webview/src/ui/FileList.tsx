import { useEffect, useRef } from 'react';
import type { FileEntry } from '../fileEntry';

interface Props {
  files: FileEntry[];
  currentId: string | null;
  referenceId: string | null;
  onSelect: (id: string) => void;
  onOpenFolder?: () => void;
  onLoadExamples?: () => void;
}

function describe(entry: FileEntry): string {
  if (entry.error) return '读取失败';
  const format = entry.format;
  if (!format) return '';
  const { width, height } = format;
  if (format.type.startsWith('yuv')) return `${width}×${height} · ${format.type.toUpperCase()} ${format.yuv.order}`;
  const kind = format.cfa ?? '灰度';
  const depth = format.storage.kind === 'packed' ? `MIPI RAW${format.storage.bits}` : `${format.bits} 位${format.align === 'auto' ? '' : ' ' + format.align.toUpperCase()}`;
  return `${width}×${height} · ${kind} · ${depth}`;
}

export function FileList({ files, currentId, referenceId, onSelect, onOpenFolder, onLoadExamples }: Props) {
  const list = useRef<HTMLUListElement>(null);

  // Keep the selection visible when the keyboard moves it out of the scrolled area.
  useEffect(() => {
    list.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [currentId]);

  return (
    <aside className="files">
      <div className="files-actions">
        <h2>图像序列 <span>{files.length}</span></h2>
        {onOpenFolder && <button onClick={onOpenFolder}>打开文件夹</button>}
        {onLoadExamples && <button onClick={onLoadExamples}>加载示例</button>}
      </div>
      <ul ref={list} className="file-list" onKeyDown={event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const index = buttons.findIndex(button => button === event.target);
        if (index < 0) return;
        event.preventDefault();
        const next = buttons[index + (event.key === 'ArrowDown' ? 1 : -1)];
        next?.focus();
        next?.click();
      }}>
        {files.map(entry => (
          <li
            key={entry.id}
            className={entry.id === currentId ? 'file selected' : 'file'}
            title={`${entry.name}\n${describe(entry)}`}
          >
            <button className="file-trigger" disabled={entry.id === referenceId} aria-current={entry.id === currentId ? 'true' : undefined} onClick={() => onSelect(entry.id)}>
              <span className="file-name">
                <span className="file-name-start">{entry.name.slice(0, -17)}</span>
                <span>{entry.name.slice(-17)}</span>
              </span>
              <span className="file-meta">{entry.id === referenceId ? 'B 参考 · ' : ''}{describe(entry)}</span>
            </button>
          </li>
        ))}
      </ul>
      {!files.length && <p className="files-empty">尚未打开文件</p>}
    </aside>
  );
}
