import * as vscode from 'vscode';

/**
 * 可释放资源的基类
 */
export abstract class Disposable {
  private _isDisposed = false;

  protected _disposables: vscode.Disposable[] = [];

  public dispose(): void {
    if (this._isDisposed) {
      return;
    }
    this._isDisposed = true;
    this._disposables.forEach(d => d.dispose());
  }

  protected _register<T extends vscode.Disposable>(value: T): T {
    if (this._isDisposed) {
      value.dispose();
    } else {
      this._disposables.push(value);
    }
    return value;
  }

  protected get isDisposed(): boolean {
    return this._isDisposed;
  }
}

/**
 * RAW图像文档模型
 *
 * The document holds only the file's size. The webview fetches the bytes itself
 * from a webview URI, so a 16 MB sensor dump is never loaded twice — once in
 * the extension host and once in the webview.
 */
export class RawImageDocument extends Disposable implements vscode.CustomDocument {
  private readonly _uri: vscode.Uri;
  private readonly _size: number;

  private constructor(uri: vscode.Uri, size: number) {
    super();
    this._uri = uri;
    this._size = size;
  }

  static async create(uri: vscode.Uri): Promise<RawImageDocument> {
    return new RawImageDocument(uri, await RawImageDocument.fileSize(uri));
  }

  private static async fileSize(uri: vscode.Uri): Promise<number> {
    if (uri.scheme === 'untitled') {
      return 0;
    }
    try {
      return (await vscode.workspace.fs.stat(uri)).size;
    } catch {
      // A file that vanished between open and stat reads as empty rather than
      // failing the editor; the webview then reports the fetch failure.
      return 0;
    }
  }

  public get uri(): vscode.Uri {
    return this._uri;
  }

  /** Bytes in the file. */
  public get size(): number {
    return this._size;
  }

  private readonly _onDidDispose = this._register(new vscode.EventEmitter<void>());
  public readonly onDidDispose = this._onDidDispose.event;

  private readonly _onDidChangeDocument = this._register(new vscode.EventEmitter<{
    readonly content?: Uint8Array;
  }>());
  public readonly onDidChangeContent = this._onDidChangeDocument.event;

  dispose(): void {
    this._onDidDispose.fire();
    super.dispose();
  }
}