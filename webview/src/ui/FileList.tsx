import { useEffect, useRef } from 'react';
import { useT } from '../i18nContext';
import type { FileEntry } from '../fileEntry';

interface Props {
  files: FileEntry[];
  currentId: string | null;
  referenceId: string | null;
  onSelect: (id: string) => void;
  onOpenFolder?: () => void;
  onLoadExamples?: () => void;
}

function describe(entry: FileEntry, t: ReturnType<typeof useT>): string {
  if (entry.error) return t('files.readFailed');
  const format = entry.format;
  if (!format) return '';
  const { width, height } = format;
  if (format.type.startsWith('yuv')) {
    return t('files.metaYuv', { width, height, type: format.type.toUpperCase(), order: format.yuv.order });
  }
  const kind = format.cfa ?? t('files.mono');
  const depth = format.storage.kind === 'packed'
    ? t('files.depthPacked', { bits: format.storage.bits })
    : format.align === 'auto'
      ? t('files.depthBits', { bits: format.bits })
      : t('files.depthAligned', { bits: format.bits, align: format.align.toUpperCase() });
  return t('files.meta', { width, height, kind, depth });
}

export function FileList({ files, currentId, referenceId, onSelect, onOpenFolder, onLoadExamples }: Props) {
  const t = useT();
  const list = useRef<HTMLUListElement>(null);

  // Keep the selection visible when the keyboard moves it out of the scrolled area.
  useEffect(() => {
    list.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [currentId]);

  return (
    <aside className="files">
      <div className="files-actions">
        <h2>{t('files.heading')} <span>{files.length}</span></h2>
        {onOpenFolder && <button onClick={onOpenFolder}>{t('app.openFolder')}</button>}
        {onLoadExamples && <button onClick={onLoadExamples}>{t('files.loadSamples')}</button>}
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
            title={`${entry.name}\n${describe(entry, t)}`}
          >
            <button className="file-trigger" disabled={entry.id === referenceId} aria-current={entry.id === currentId ? 'true' : undefined} onClick={() => onSelect(entry.id)}>
              <span className="file-name">
                <span className="file-name-start">{entry.name.slice(0, -17)}</span>
                <span>{entry.name.slice(-17)}</span>
              </span>
              <span className="file-meta">{entry.id === referenceId ? t('files.reference') : ''}{describe(entry, t)}</span>
            </button>
          </li>
        ))}
      </ul>
      {!files.length && <p className="files-empty">{t('files.empty')}</p>}
    </aside>
  );
}
