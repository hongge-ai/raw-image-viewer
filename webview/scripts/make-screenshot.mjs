import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const dist = resolve(import.meta.dirname, '../dist/webview');
const examples = resolve(import.meta.dirname, '../examples');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const siblings = [
  ['w2688_h1520_10bit_RGGB.raw', 8171520],
  ['Crop_1024x576_MIPI12_RGGB.raw', 884736],
  ['Lena_512x512_8bit.raw', 262144],
  ['Cameraman_512x512_8bit.raw', 262144],
];
const initial = 'Lena_512x512_8bit.raw';

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  try {
    if (url.pathname.startsWith('/files/')) {
      const body = await readFile(join(examples, decodeURIComponent(url.pathname.slice(7))));
      response.writeHead(200, { 'content-type': 'application/octet-stream' });
      response.end(body);
      return;
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const body = await readFile(join(dist, file));
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end('not found');
  }
});

await new Promise(done => server.listen(0, '127.0.0.1', done));
const { port } = server.address();
const origin = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1400, height: 880 }, deviceScaleFactor: 1 });

await page.addInitScript(({ origin, initial, names, locale }) => {
  window.acquireVsCodeApi = () => ({
    postMessage(message) {
      if (message?.type !== 'ready') return;
      setTimeout(() => {
        window.postMessage({
          type: 'init',
          body: {
            fileName: initial,
            size: 262144,
            uri: `${origin}/files/${initial}`,
            siblings: names.map(([name, size]) => ({
              name,
              size,
              uri: `${origin}/files/${encodeURIComponent(name)}`,
            })),
            locale,
          },
        }, '*');
      }, 0);
    },
    getState() { return undefined; },
    setState() {},
  });
}, { origin, initial, names: siblings, locale: process.env.LOCALE || 'en' });

await page.goto(`${origin}/`);
await page.waitForSelector('canvas', { timeout: 20000 });
await page.waitForTimeout(1200);

// Hover the middle of the image so the pixel readout and corner chip are visible.
const canvas = page.locator('canvas');
const box = await canvas.boundingBox();
await page.mouse.move(box.x + box.width * 0.52, box.y + box.height * 0.45);
await page.waitForTimeout(400);

const target = resolve(import.meta.dirname, '../docs/screenshot.png');
await page.screenshot({ path: target });
await browser.close();
server.close();
console.log(`wrote ${target}`);
