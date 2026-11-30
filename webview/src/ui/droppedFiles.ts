/** The files in a drop, following dropped folders recursively. */
export async function collectDroppedFiles(data: DataTransfer): Promise<File[]> {
  const entries = Array.from(data.items)
    .filter(item => item.kind === 'file')
    .map(item => item.webkitGetAsEntry())
    .filter((entry): entry is FileSystemEntry => entry !== null);
  if (!entries.length) return Array.from(data.files);
  const files: File[] = [];
  for (const entry of entries) await collectEntry(entry, files);
  return files;
}

async function collectEntry(entry: FileSystemEntry, files: File[]): Promise<void> {
  if (entry.isFile) {
    files.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)));
  } else if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries hands out at most 100 entries per call and must not overlap, so ask until it runs dry.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const child of batch) await collectEntry(child, files);
    }
  }
}
