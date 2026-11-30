import { yuvOrderIndex } from '../core/layout';
import { AppError } from '../core/errors';
import type { Cfa, Demosaic, YuvFormat } from '../core/types';
import { LUT_WIDTH, PALETTES, buildLut } from './palettes';
import { DEMOSAIC_FS, DISPLAY_FS, FULLSCREEN_VS, YUV_FS } from './shaders';

/** Placement of the image in the canvas's device pixels; x/y is its top-left corner. */
export interface ViewTransform {
  scaleX: number;
  scaleY: number;
  x: number;
  y: number;
}

export type FrameSource =
  | {
      kind: 'raw';
      bytes: Uint8Array;
      lineBytes: number;
      /** 0 for one byte per sample, 1 for two, otherwise the MIPI bit width. */
      packing: number;
      bigEndian: boolean;
      /** Largest stored value. */
      valueMax: number;
      width: number;
      height: number;
    }
  | {
      kind: 'yuv';
      bytes: Uint8Array;
      lineBytes: number;
      chromaLineBytes: number;
      layout: 444 | 420 | 422;
      order: number;
      width: number;
      height: number;
    }
  | { kind: 'image'; bitmap: ImageBitmap };

export interface FrameParams {
  cfa: Cfa | null;
  /** Stored values shown as pure black and pure white. */
  black: number;
  white: number;
  demosaic: Demosaic;
  wb: readonly [number, number, number];
  ev: number;
  gamma: number;
  palette: number;
  clip: boolean;
  /** How YUV data is laid out and converted; null for other data. */
  yuv: YuvFormat | null;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;

const DEMOSAIC_MODE: Record<Demosaic, number> = { gray: 0, mosaic: 1, bilinear: 2, nearest: 3, malvar: 4 };

/** The scale and offset that map stored luma and chroma onto 0..1 and -0.5..0.5, per colour standard. */
function yuvTransform(yuv: YuvFormat): { luma: [number, number]; chroma: [number, number]; kv: [number, number, number]; ku: [number, number, number] } {
  const limited = yuv.range === 'limited';
  const bt709 = yuv.matrix === 'bt709';
  return {
    luma: [limited ? 16 / 255 : 0, limited ? 255 / 219 : 1],
    chroma: [128 / 255, limited ? 255 / 224 : 1],
    kv: bt709 ? [1.5748, -0.4681, 0] : [1.402, -0.714136, 0],
    ku: bt709 ? [0, -0.1873, 1.8156] : [0, -0.344136, 1.772],
  };
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new AppError('error.shaderCreate');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    throw new AppError('error.shaderCompile', {
      reason: log || (gl.isContextLost() ? 'contextLost' : 'noReason'),
    });
  }
  return shader;
}

function link(gl: WebGL2RenderingContext, source: string): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new AppError('error.shaderCreate');
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, FULLSCREEN_VS));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, source));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new AppError('error.shaderLink', { reason: gl.getProgramInfoLog(program) || 'noReason' });
  }
  return program;
}

function uniforms(gl: WebGL2RenderingContext, program: WebGLProgram, names: string[]): Uniforms {
  const found: Uniforms = {};
  for (const name of names) found[name] = gl.getUniformLocation(program, name);
  return found;
}

function nearest(gl: WebGL2RenderingContext, texture: WebGLTexture): void {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function sizeOf(source: FrameSource): [number, number] {
  if (source.kind === 'image') return [source.bitmap.width, source.bitmap.height];
  return [source.width, source.height];
}

/**
 * The image at its own resolution with the display settings applied, as PNG bytes.
 *
 * A detached canvas is drawn into through a throwaway renderer, so the export is
 * independent of the zoom and pan on screen and leaves the visible view alone.
 * Standard images are already display-ready and are written back as they are.
 */
export async function renderPng(source: FrameSource, params: FrameParams): Promise<Blob> {
  const [width, height] = sizeOf(source);
  if (width <= 0 || height <= 0) throw new AppError('error.zeroSize');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const renderer = new RawRenderer(canvas);
  try {
    renderer.setSource(source);
    renderer.draw(params, { scaleX: 1, scaleY: 1, x: 0, y: 0 });
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new AppError('error.exportFailed');
    return blob;
  } finally {
    renderer.dispose();
  }
}

/**
 * Draws raw, YUV or decoded images to a canvas with WebGL2.
 *
 * The file's bytes sit in one texture that the shaders address by byte offset. Changing a setting
 * that alters the image itself (levels, demosaicing, YUV order…) re-runs a full-resolution pass that
 * writes the result (and its mipmaps); every frame then only places that result on screen and applies
 * the display-only settings, so both kinds of change are immediate.
 */
export class RawRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly demosaicProgram: WebGLProgram;
  private readonly yuvProgram: WebGLProgram;
  private readonly displayProgram: WebGLProgram;
  private readonly demosaicUniforms: Uniforms;
  private readonly yuvUniforms: Uniforms;
  private readonly displayUniforms: Uniforms;
  private readonly framebuffer: WebGLFramebuffer;
  private readonly lutTexture: WebGLTexture;
  private readonly maxTextureSize: number;
  private rgbFormat: number;
  private bytesTexture: WebGLTexture | null = null;
  private imageTexture: WebGLTexture | null = null;
  private kind: FrameSource['kind'] = 'image';
  private width = 0;
  private height = 0;
  private packing = 0;
  private bigEndian = false;
  private valueMax = 255;
  private lineBytes = 0;
  private chromaLineBytes = 0;
  /** Bytes covered by the byte texture, padding included. */
  private byteCount = 0;
  private layout = 420;
  private pass1Key = '';

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // The viewer only draws when something changes, so the buffer is kept between draws and the
    // canvas never comes back empty when the browser recomposites or captures it in between.
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new AppError('error.noWebgl2');
    this.gl = gl;
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    // Half-float keeps values above white for the clipping marker; plain 8-bit is the fallback.
    this.rgbFormat = gl.getExtension('EXT_color_buffer_float') ? gl.RGBA16F : gl.RGBA8;

    this.demosaicProgram = link(gl, DEMOSAIC_FS);
    this.yuvProgram = link(gl, YUV_FS);
    this.displayProgram = link(gl, DISPLAY_FS);
    this.demosaicUniforms = uniforms(gl, this.demosaicProgram, [
      'uBytes', 'uStride', 'uByteCount', 'uSize', 'uLineBytes', 'uPacking', 'uBigEndian', 'uValueScale',
      'uRange', 'uWb', 'uRSite', 'uBSite', 'uMode',
    ]);
    this.yuvUniforms = uniforms(gl, this.yuvProgram, [
      'uBytes', 'uStride', 'uByteCount', 'uSize', 'uLineBytes', 'uChromaLineBytes', 'uLayout', 'uOrder',
      'uLuma', 'uChroma', 'uKv', 'uKu',
    ]);
    this.displayUniforms = uniforms(gl, this.displayProgram, [
      'uImage', 'uLut', 'uImageSize', 'uViewScale', 'uViewOffset', 'uViewportHeight',
      'uGain', 'uGamma', 'uLinear', 'uLutIndex', 'uLutCount', 'uClip',
    ]);
    this.framebuffer = gl.createFramebuffer() as WebGLFramebuffer;
    this.lutTexture = gl.createTexture() as WebGLTexture;
    nearest(gl, this.lutTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, LUT_WIDTH, PALETTES.length, 0, gl.RGB, gl.UNSIGNED_BYTE, buildLut());
  }

  setSource(source: FrameSource): void {
    const gl = this.gl;
    const [width, height] = sizeOf(source);
    if (width <= 0 || height <= 0) throw new AppError('error.zeroSize');
    if (width > this.maxTextureSize || height > this.maxTextureSize) {
      throw new AppError('error.textureLimit', { width, height, limit: this.maxTextureSize });
    }

    if (this.bytesTexture) gl.deleteTexture(this.bytesTexture);
    if (this.imageTexture) gl.deleteTexture(this.imageTexture);
    this.bytesTexture = null;
    this.imageTexture = null;
    this.pass1Key = '';
    this.kind = source.kind;
    this.width = width;
    this.height = height;

    if (source.kind === 'image') {
      // Decoded images keep their display-ready 8-bit values and are never rendered into.
      this.imageTexture = this.allocateImage(width, height, gl.RGBA8);
      gl.bindTexture(gl.TEXTURE_2D, this.imageTexture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source.bitmap);
      gl.generateMipmap(gl.TEXTURE_2D);
      return;
    }

    this.lineBytes = source.lineBytes;
    this.uploadBytes(source.bytes);
    if (source.kind === 'yuv') {
      this.chromaLineBytes = source.chromaLineBytes;
      this.layout = source.layout;
      this.imageTexture = this.allocateImage(width, height, gl.RGBA8);
    } else {
      this.packing = source.packing;
      this.bigEndian = source.bigEndian;
      this.valueMax = source.valueMax;
      this.imageTexture = this.allocateImage(width, height, this.rgbFormat);
    }

    // A GPU may refuse to render into a half-float buffer this large; fall back before drawing.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    for (let attempt = 0; ; attempt++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.imageTexture, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) break;
      if (attempt > 0 || this.rgbFormat === gl.RGBA8) throw new AppError('error.textureCreate', { width, height });
      this.rgbFormat = gl.RGBA8;
      gl.deleteTexture(this.imageTexture);
      this.imageTexture = this.allocateImage(width, height, this.rgbFormat);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  draw(params: FrameParams, view: ViewTransform): void {
    if (!this.imageTexture) return;
    const key = [
      this.kind, params.cfa ?? '', params.black, params.white, params.demosaic, params.wb.join(','),
      params.yuv ? `${params.yuv.order}/${params.yuv.matrix}/${params.yuv.range}` : '',
    ].join('|');
    if (this.kind !== 'image' && key !== this.pass1Key) {
      this.runImagePass(params);
      this.pass1Key = key;
    }
    this.runDisplayPass(params, view);
  }

  dispose(): void {
    const gl = this.gl;
    // The context itself is left alone: a canvas keeps its first context for good, and a
    // remount (React strict mode does this in development) needs it alive to draw again.
    if (this.bytesTexture) gl.deleteTexture(this.bytesTexture);
    if (this.imageTexture) gl.deleteTexture(this.imageTexture);
    gl.deleteTexture(this.lutTexture);
    gl.deleteFramebuffer(this.framebuffer);
    gl.deleteProgram(this.demosaicProgram);
    gl.deleteProgram(this.yuvProgram);
    gl.deleteProgram(this.displayProgram);
  }

  /** The file's bytes as a one-byte-per-texel texture, `lineBytes` wide so lines stay addressable. */
  private uploadBytes(bytes: Uint8Array): void {
    const gl = this.gl;
    const stride = Math.max(1, this.lineBytes);
    const rows = Math.ceil(bytes.byteLength / stride);
    const limit = this.maxTextureSize;
    if (stride > limit || rows > limit) {
      throw new AppError('error.strideLimit', { stride, rows, limit });
    }
    // A partial last row has to be padded out to a whole texture line.
    this.byteCount = stride * rows;
    const full = this.byteCount === bytes.byteLength ? bytes : bytes.slice(0, this.byteCount);
    const texture = gl.createTexture() as WebGLTexture;
    nearest(gl, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, stride, rows, 0, gl.RED, gl.UNSIGNED_BYTE, full);
    this.bytesTexture = texture;
  }

  private bindBytes(program: WebGLProgram, u: Uniforms): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bytesTexture);
    gl.useProgram(program);
    gl.uniform1i(u.uBytes, 0);
    gl.uniform1i(u.uStride, this.lineBytes);
    gl.uniform1i(u.uByteCount, this.byteCount);
  }

  /** Storage with a full mip chain, so zooming out averages instead of aliasing. */
  private allocateImage(width: number, height: number, format: number): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // Linear minification with nearest magnification: smooth when small, crisp pixels when large.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, format, width, height);
    return texture;
  }

  /** The pass that writes the displayed image for raw and YUV data. */
  private runImagePass(params: FrameParams): void {
    if (!this.bytesTexture || !this.imageTexture) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, this.width, this.height);
    if (this.kind === 'yuv') {
      const u = this.yuvUniforms;
      this.bindBytes(this.yuvProgram, u);
      const yuv = params.yuv ?? { order: 'I420' as const, matrix: 'bt601' as const, range: 'limited' as const };
      const transform = yuvTransform(yuv);
      gl.uniform2i(u.uSize, this.width, this.height);
      gl.uniform1i(u.uLineBytes, this.lineBytes);
      gl.uniform1i(u.uChromaLineBytes, this.chromaLineBytes);
      gl.uniform1i(u.uLayout, this.layout);
      gl.uniform1i(u.uOrder, yuvOrderIndex(yuv.order));
      gl.uniform2f(u.uLuma, transform.luma[0], transform.luma[1]);
      gl.uniform2f(u.uChroma, transform.chroma[0], transform.chroma[1]);
      gl.uniform3f(u.uKv, transform.kv[0], transform.kv[1], transform.kv[2]);
      gl.uniform3f(u.uKu, transform.ku[0], transform.ku[1], transform.ku[2]);
    } else {
      const u = this.demosaicUniforms;
      this.bindBytes(this.demosaicProgram, u);
      gl.uniform2i(u.uSize, this.width, this.height);
      gl.uniform1i(u.uLineBytes, this.lineBytes);
      gl.uniform1i(u.uPacking, this.packing);
      gl.uniform1i(u.uBigEndian, this.bigEndian ? 1 : 0);
      gl.uniform1f(u.uValueScale, 1 / this.valueMax);
      gl.uniform2f(u.uRange, params.black / this.valueMax, params.white / this.valueMax);
      gl.uniform3f(u.uWb, params.wb[0], params.wb[1], params.wb[2]);
      // CFA names list the 2×2 tile row by row, so a colour's letter index is its site number.
      gl.uniform1i(u.uRSite, params.cfa ? params.cfa.indexOf('R') : 0);
      gl.uniform1i(u.uBSite, params.cfa ? params.cfa.indexOf('B') : 2);
      gl.uniform1i(u.uMode, params.cfa ? DEMOSAIC_MODE[params.demosaic] : DEMOSAIC_MODE.gray);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTexture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  private runDisplayPass(params: FrameParams, view: ViewTransform): void {
    const gl = this.gl;
    const u = this.displayUniforms;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.displayProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTexture);
    gl.uniform1i(u.uImage, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTexture);
    gl.uniform1i(u.uLut, 1);
    gl.uniform2f(u.uImageSize, this.width, this.height);
    gl.uniform2f(u.uViewScale, view.scaleX, view.scaleY);
    // A whole-pixel offset keeps an integer zoom centred on texels instead of straddling two rows.
    gl.uniform2f(u.uViewOffset, Math.round(view.x), Math.round(view.y));
    gl.uniform1f(u.uViewportHeight, this.canvas.height);
    gl.uniform1f(u.uGain, 2 ** params.ev);
    gl.uniform1f(u.uGamma, Math.max(params.gamma, 1e-3));
    gl.uniform1f(u.uLinear, this.kind === 'raw' ? 1 : 0);
    gl.uniform1f(u.uLutIndex, params.palette);
    gl.uniform1f(u.uLutCount, PALETTES.length);
    gl.uniform1i(u.uClip, params.clip ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
