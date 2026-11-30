import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { normalizeLocale, translate, localeTag } from './i18n';
import type { Locale, MessageParams } from './i18n';
import type { Note } from './fileEntry';

/**
 * The editor's language arrives with the host's init message, after the tree has
 * mounted, so the locale lives in a tiny store rather than a provider prop.
 */
let current: Locale = 'en';
const listeners = new Set<() => void>();

export function setAppLocale(raw?: string): void {
  const next = normalizeLocale(raw);
  if (next === current) return;
  current = next;
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface I18n {
  locale: Locale;
  /** BCP 47 tag for number formatting. */
  tag: string;
  t: (key: string, params?: MessageParams) => string;
  /** Translate stored notes, joining the parts with a space. */
  notes: (notes: readonly Note[]) => string;
}

export function useI18n(): I18n {
  const locale = useSyncExternalStore(subscribe, () => current, () => 'en' as Locale);
  return useMemo<I18n>(() => {
    const t = (key: string, params?: MessageParams) => translate(locale, key, params);
    return {
      locale,
      tag: localeTag(locale),
      t,
      notes: (list: readonly Note[]) => list.map(note => t(note.key, note.params)).join(' '),
    };
  }, [locale]);
}

export function useT(): I18n['t'] {
  const { t } = useI18n();
  return useCallback(t, [t]);
}
