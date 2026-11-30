/**
 * The webview URI with a query that changes whenever the file's bytes do.
 *
 * The webview fetches file contents by URL and the browser caches what it gets.
 * When the host reports that a file changed on disk, the same URL would hand
 * back the old bytes, so the version goes into the query string instead.
 */
export function withVersion(uri: string, version?: number): string {
  const stamp = `v=${version ?? 0}`;
  return uri.includes('?') ? `${uri}&${stamp}` : `${uri}?${stamp}`;
}
