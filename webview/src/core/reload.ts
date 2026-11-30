/** One file the host saw change on disk. */
export interface FileChange {
  name: string;
  size: number;
}

/**
 * Which of the open files a batch of change events affects.
 *
 * The host watches the document's folder and reports what moved, but the list
 * also holds files the host never mentioned (browser pickers) and the same name
 * can arrive several times in one burst of writes. The indices come back in list
 * order, each with the size the file has now; a later event for the same name
 * wins, because it describes a later state of the file.
 */
export function changedEntries<T extends { name: string; size: number }>(
  entries: readonly T[],
  changes: readonly FileChange[],
): { index: number; size: number }[] {
  const sizes = new Map<string, number>();
  for (const change of changes) sizes.set(change.name, change.size);
  if (!sizes.size) return [];
  const found: { index: number; size: number }[] = [];
  for (let index = 0; index < entries.length; index++) {
    const size = sizes.get(entries[index].name);
    if (size !== undefined) found.push({ index, size });
  }
  return found;
}
