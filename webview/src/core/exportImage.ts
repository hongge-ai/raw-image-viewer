/** The name a PNG export of this image is offered under. */
export function pngName(fileName: string, width: number, height: number): string {
  const dot = fileName.lastIndexOf('.');
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  return `${stem}_${width}x${height}.png`;
}
