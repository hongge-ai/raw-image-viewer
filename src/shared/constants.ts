/**
 * Names that identify this extension to VS Code. The `raw-image-viewer` prefix
 * is the extension's id and cannot change without moving it to a new listing.
 */
export const EXTENSION_ID = 'raw-image-viewer';
export const VIEW_TYPE_RAW = 'raw-image-viewer.rawImage';
export const VIEW_TYPE_BIN = 'raw-image-viewer.binImage';

/** Configuration keys. */
export const CONFIG_KEYS = {
  ENABLE_BIN_SUPPORT: 'raw-image-viewer.enableBinSupport',
} as const;

/**
 * Extensions listed next to the open document. Headerless sensor and video data
 * has no single extension, so the common spellings are all accepted.
 *
 * The 10-bit YUV spellings (p010, p210, p016, p216) are deliberately absent: the
 * viewer reads YUV as 8-bit planes, so listing them would offer a file it cannot
 * show correctly. Add them back together with the bit depth, not before.
 */
export const RAW_FILE_EXTENSIONS = [
  'raw', 'bin', 'rggb', 'bggr', 'grbg', 'gbrg',
  'yuv', 'nv12', 'nv21', 'nv16', 'nv61', 'i420', 'yv12', 'yuyv', 'uyvy', 'yvyu', 'vyuy',
] as const;

export const IMAGE_FILE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp', 'avif'] as const;

/** Files the viewer offers in its sequence list. */
export const VIEWABLE_FILE_EXTENSIONS = new Set<string>([
  ...RAW_FILE_EXTENSIONS,
  ...IMAGE_FILE_EXTENSIONS,
]);

/**
 * Whether a file name belongs in the sequence list. Only the extension counts;
 * a name without one is headerless data with no way to recognise it, so it is
 * left out rather than guessed at.
 */
export function isViewableFile(name: string): boolean {
  const dot = name.lastIndexOf('.');
  if (dot < 0 || dot === name.length - 1) {
    return false;
  }
  return VIEWABLE_FILE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}
