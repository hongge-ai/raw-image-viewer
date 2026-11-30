import { expect } from '@playwright/test';

export const WORKSPACE = '.inspection-workspace';
export const CANVAS = 'canvas';

/** Deterministic 8-bit samples so a rendered frame can be reasoned about. */
export function ramp(size) {
  const bytes = Buffer.alloc(size);
  for (let i = 0; i < size; i++) bytes[i] = i & 0xff;
  return bytes;
}

export function sample(name, size) {
  return { name, size, bytes: ramp(size) };
}

export const LENA = sample('Lena_512x512_8bit.raw', 512 * 512);
export const BABOON = sample('Baboon_512x512_8bit.raw', 512 * 512);
export const PEPPERS = sample('Peppers_512x512_8bit.raw', 512 * 512);

/**
 * Boot the production bundle with the same host contract the extension uses:
 * a `ready` message answered by an `init` message, and file bytes fetched from
 * `uri`. The bytes are served by Playwright routes, so nothing has to be on disk.
 */
export async function openWebview(page, options = {}) {
  const files = options.files ?? [LENA, BABOON, PEPPERS];
  const initial = options.initial ?? files[0];
  const locale = options.locale ?? 'en';

  for (const file of files) {
    // The viewer fetches through a URI carrying a version query, so the match is
    // on the path rather than the whole URL.
    await page.route(url => url.pathname.endsWith(`/${file.name}`), route =>
      route.fulfill({ status: 200, contentType: 'application/octet-stream', body: file.bytes }));
  }

  await page.addInitScript(({ names, initialName, initialSize, locale }) => {
    window.__postedToHost = [];
    const origin = window.location.origin;
    window.acquireVsCodeApi = () => ({
      postMessage(message) {
        window.__postedToHost.push(message);
        if (message?.type !== 'ready') return;
        setTimeout(() => {
          window.postMessage({
            type: 'init',
            body: {
              fileName: initialName,
              size: initialSize,
              uri: `${origin}/${encodeURIComponent(initialName)}`,
              siblings: names.map(([name, size]) => ({
                name,
                size,
                uri: `${origin}/${encodeURIComponent(name)}`,
              })),
              locale,
            },
          }, '*');
        }, 0);
      },
      getState() { return undefined; },
      setState() {},
    });
  }, {
    names: files.map(file => [file.name, file.size]),
    initialName: initial.name,
    initialSize: initial.size,
    locale,
  });

  await page.goto('/');
  await expect(page.locator(WORKSPACE)).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__postedToHost)).toContainEqual({ type: 'ready' });
  if (options.expectCanvas !== false) await expect(page.locator(CANVAS)).toBeVisible();
}

export function messagesToHost(page) {
  return page.evaluate(() => window.__postedToHost);
}

export function sequenceItem(page, name) {
  return page.locator('.file').filter({ hasText: name });
}
