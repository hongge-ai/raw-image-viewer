import { AppError } from '../core/errors';
import { translate } from '../i18n';
import type { Locale } from '../i18n';

/** An error's message key in the current language; anything else keeps its own text. */
export function errorText(locale: Locale, error: unknown): string {
  if (error instanceof AppError) return translate(locale, error.key, error.params);
  return error instanceof Error ? error.message : String(error);
}
