/**
 * 扩展和webview之间的消息类型定义
 */
export interface WebviewMessage {
  type: string;
  body?: any;
  requestId?: number;
}

/**
 * A file that sits next to the document in the same folder. The webview reads it
 * by fetching `uri`, which the host derives with `asWebviewUri`.
 */
export interface SiblingFile {
  name: string;
  size: number;
  uri: string;
}

export interface InitMessage extends WebviewMessage {
  type: 'init';
  body: {
    /** Basename of the file this editor was opened with. */
    fileName: string;
    /** Size in bytes; the filename heuristics need it before the fetch resolves. */
    size: number;
    /** Webview URI of the file. The webview fetches the bytes itself. */
    uri: string;
    /** Other readable files in the same folder, sorted by name. */
    siblings: SiblingFile[];
    /** VS Code UI language (e.g. "en", "en-us", "zh-cn") */
    locale?: string;
  };
}

export interface SiblingsMessage extends WebviewMessage {
  type: 'siblings';
  body: {
    siblings: SiblingFile[];
  };
}

export interface RefreshMessage extends WebviewMessage {
  type: 'refresh';
}

export interface ReadyMessage extends WebviewMessage {
  type: 'ready';
}

export interface ResponseMessage extends WebviewMessage {
  type: 'response';
  requestId: number;
  body: any;
}

/**
 * 图像参数类型
 */
export type PixelFormat = 'grayscale' | 'rgb' | 'rggb' | 'grbg' | 'gbrg' | 'bggr';

export type StorageMode = 'packed' | 'word16';

export interface ImageParams {
  width: number;
  height: number;
  bitsPerPixel: number;
  pixelFormat: PixelFormat;
  storageMode: StorageMode;
}

/**
 * 分辨率预设
 */
export interface Resolution {
  name: string;
  width: number;
  height: number;
}

export interface ResolutionCandidate extends Resolution {
  ratio: string;
  source: 'preset' | 'factor';
}

/**
 * 扩展配置设置
 */
export interface ExtensionConfig {
  enableBinSupport: boolean;
}
