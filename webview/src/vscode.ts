export interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
  }
}

/** The host API; null when the bundle runs in a plain browser (vite dev, preview). */
export const vscode: VsCodeApi | null =
  typeof window !== 'undefined' && typeof window.acquireVsCodeApi === 'function'
    ? window.acquireVsCodeApi()
    : null;

/** A file in the same folder as the document, already resolved to a webview URI. */
export interface SiblingFile {
  name: string;
  size: number;
  uri: string;
}

export interface HostInit {
  fileName: string;
  size: number;
  /** Webview URI of the document the editor was opened with. */
  uri: string;
  /** Other readable files in the same folder. */
  siblings: SiblingFile[];
  locale?: string;
}

/**
 * Ask the host for the document behind this editor. The bytes are fetched from
 * the webview URI instead of being serialized through postMessage, which keeps
 * large RAW frames off the message channel.
 */
export function onHostInit(handler: (init: HostInit) => void): () => void {
  if (!vscode) return () => {};
  const listener = (event: MessageEvent) => {
    const message = event.data as { type?: string; body?: HostInit } | undefined;
    if (message?.type === 'init' && message.body) handler(message.body);
  };
  window.addEventListener('message', listener);
  vscode.postMessage({ type: 'ready' });
  return () => window.removeEventListener('message', listener);
}
