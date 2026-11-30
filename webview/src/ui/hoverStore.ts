import { useSyncExternalStore } from 'react';

/** Text describing the pixel under the pointer, or null when the pointer is off the image. */
let current: string | null = null;
const listeners = new Set<() => void>();

export const hoverStore = {
  get: (): string | null => current,
  set(text: string | null): void {
    if (text === current) return;
    current = text;
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function useHover(): string | null {
  return useSyncExternalStore(hoverStore.subscribe, hoverStore.get);
}
