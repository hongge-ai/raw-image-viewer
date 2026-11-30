/**
 * An error that carries a message key instead of a sentence, so the interface
 * can show it in whichever language the editor is running in.
 */
export class AppError extends Error {
  constructor(
    readonly key: string,
    readonly params?: Record<string, string | number>,
  ) {
    super(key);
    this.name = 'AppError';
  }
}
