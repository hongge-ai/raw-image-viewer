import * as assert from 'assert';
import { isViewableFile } from '../../shared/constants';

suite('isViewableFile', () => {
  test('accepts the headerless formats the viewer decodes', () => {
    for (const name of [
      'Lena_512x512_8bit.raw',
      'frame.bin',
      'capture_rggb.raw',
      'seq_1920x1080.yuv',
      'preview.nv12',
      'still.png',
      'still.JPEG',
      'scan.bmp',
    ]) {
      assert.strictEqual(isViewableFile(name), true, name);
    }
  });

  test('rejects files the viewer cannot decode', () => {
    for (const name of ['README.md', 'main.ts', 'archive.zip', 'notes.txt', '.gitignore']) {
      assert.strictEqual(isViewableFile(name), false, name);
    }
  });

  test('rejects a name with no extension at all', () => {
    assert.strictEqual(isViewableFile('firmware'), false);
    assert.strictEqual(isViewableFile('trailing.'), false);
  });

  test('matches the extension case-insensitively', () => {
    assert.strictEqual(isViewableFile('FRAME.RAW'), true);
    assert.strictEqual(isViewableFile('Frame.Bin'), true);
  });

  test('only looks at the last extension', () => {
    assert.strictEqual(isViewableFile('frame.raw.bak'), false);
    assert.strictEqual(isViewableFile('capture.yuv.raw'), true);
  });
});
