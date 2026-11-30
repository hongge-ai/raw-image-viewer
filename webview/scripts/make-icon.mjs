import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const SIZE = 128;
const SS = 4; // supersampling factor

const clamp01 = v => Math.min(1, Math.max(0, v));

/** Signed distance to a rounded rectangle centred at (cx, cy). */
function roundRect(x, y, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(x - cx) - (halfW - radius);
  const dy = Math.abs(y - cy) - (halfH - radius);
  const ax = Math.max(dx, 0);
  const ay = Math.max(dy, 0);
  return Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(dx, dy), 0) - radius;
}

/** Paint one sample; returns [r, g, b, a] in 0..1. */
function sample(x, y) {
  // Everything outside the rounded plate stays transparent.
  if (roundRect(x, y, 64, 64, 64, 64, 26) > 0) return [0, 0, 0, 0];

  let [r, g, b] = [0x12 / 255, 0x1c / 255, 0x17 / 255];

  // Inner panel behind the mosaic.
  if (roundRect(x, y, 64, 64, 46, 46, 16) <= 0) [r, g, b] = [0x18 / 255, 0x26 / 255, 0x20 / 255];

  // A 2×2 Bayer tile: R G / G B.
  const cells = [
    [44, 44, [0.60, 0.27, 0.25]],
    [84, 44, [0.27, 0.53, 0.38]],
    [44, 84, [0.27, 0.53, 0.38]],
    [84, 84, [0.24, 0.38, 0.56]],
  ];
  for (const [cx, cy, colour] of cells) {
    if (roundRect(x, y, cx, cy, 19, 19, 6) <= 0) [r, g, b] = colour;
  }

  // Reticle: a ring, a centre dot and four ticks.
  const dx = x - 64;
  const dy = y - 64;
  const dist = Math.hypot(dx, dy);
  const ink = [0.94, 0.97, 0.95];
  const ring = Math.abs(dist - 24) <= 2.4;
  const dot = dist <= 3;
  const tick = (
    (Math.abs(dy) <= 1.6 && Math.abs(dx) >= 30 && Math.abs(dx) <= 38) ||
    (Math.abs(dx) <= 1.6 && Math.abs(dy) >= 30 && Math.abs(dy) <= 38)
  );
  if (ring || dot || tick) [r, g, b] = ink;

  return [r, g, b, 1];
}

// Render supersampled, then box-filter down to SIZE.
const pixels = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const [sr, sg, sb, sa] = sample(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
        r += sr * sa; g += sg * sa; b += sb * sa; a += sa;
      }
    }
    const n = SS * SS;
    const alpha = a / n;
    const at = (y * SIZE + x) * 4;
    pixels[at] = Math.round(clamp01(alpha > 0 ? r / a : 0) * 255);
    pixels[at + 1] = Math.round(clamp01(alpha > 0 ? g / a : 0) * 255);
    pixels[at + 2] = Math.round(clamp01(alpha > 0 ? b / a : 0) * 255);
    pixels[at + 3] = Math.round(clamp01(alpha) * 255);
  }
}

// Minimal PNG writer: one filter-0 scanline per row, RGBA8.
const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0;
  pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = buffer => {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;   // bit depth
ihdr[9] = 6;   // colour type: RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const target = resolve(import.meta.dirname, '../media/icon.png');
mkdirSync(resolve(import.meta.dirname, '../media'), { recursive: true });
writeFileSync(target, png);
console.log(`wrote ${target} (${SIZE}×${SIZE}, ${png.length} bytes)`);
