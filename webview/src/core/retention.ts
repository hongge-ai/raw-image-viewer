/**
 * Ids whose decoded bytes can be dropped from memory.
 *
 * The viewer keeps every file it has opened decoded, which is fine for a handful
 * of 512×512 frames and not at all fine for a folder of 4K sensor dumps: twenty
 * of them are over 300 MB. So the entries on screen stay loaded, plus the few
 * most recently shown, and everything older lets go of its bytes — it was read
 * once and can be read again.
 *
 * @param loaded    entries that currently hold decoded bytes
 * @param useOrder  entries in the order they were last shown, most recent first
 * @param pinned    entries that must stay loaded whatever the order (A and B)
 * @param keep      how many recently used entries to keep beyond the pinned ones
 */
export function entriesToRelease(
  loaded: readonly string[],
  useOrder: readonly string[],
  pinned: readonly string[],
  keep: number,
): string[] {
  const survivors = new Set(pinned);
  let extra = 0;
  for (const id of useOrder) {
    if (extra >= keep) break;
    if (survivors.has(id)) continue;
    survivors.add(id);
    extra += 1;
  }
  return loaded.filter(id => !survivors.has(id));
}
