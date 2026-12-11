import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const assetsDir = path.resolve(__dirname, '../apps/miniprogram/miniprogram/assets');
fs.mkdirSync(assetsDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(rgba, offset, r, g, b, a) {
  if (a <= 0) return;
  const srcA = Math.min(1, Math.max(0, a / 255));
  const dstA = rgba[offset + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  rgba[offset] = Math.round((r * srcA + rgba[offset] * dstA * (1 - srcA)) / outA);
  rgba[offset + 1] = Math.round((g * srcA + rgba[offset + 1] * dstA * (1 - srcA)) / outA);
  rgba[offset + 2] = Math.round((b * srcA + rgba[offset + 2] * dstA * (1 - srcA)) / outA);
  rgba[offset + 3] = Math.round(outA * 255);
}

function fillCircle(rgba, size, cx, cy, radius, rgb, maxAlpha = 255, softEdge = 1.4) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= radius + softEdge) {
        const t = dist <= radius - softEdge ? 1 : Math.max(0, (radius + softEdge - dist) / (2 * softEdge));
        blendPixel(rgba, (y * size + x) * 4, rgb[0], rgb[1], rgb[2], Math.round(maxAlpha * t));
      }
    }
  }
}

function renderOriginBadge(size, colorRgb) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  // Ambient shadow
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - cx, y - (cy + 3));
      const maxR = size * 0.44;
      if (dist < maxR) {
        const f = 1 - dist / maxR;
        blendPixel(rgba, (y * size + x) * 4, 15, 23, 42, Math.round(f * f * 70));
      }
    }
  }

  // Crisp white ring + vibrant core + subtle inner highlight dot
  fillCircle(rgba, size, cx, cy, size * 0.34, [255, 255, 255], 255, 1.3);
  fillCircle(rgba, size, cx, cy, size * 0.23, colorRgb, 255, 1.3);
  fillCircle(rgba, size, cx, cy, size * 0.08, [255, 255, 255], 235, 1.1);

  return encodePng(size, size, rgba);
}

function renderTargetBeacon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  // Warm coral outer pulse halo
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      const maxR = size * 0.48;
      if (dist < maxR) {
        const f = 1 - dist / maxR;
        blendPixel(rgba, (y * size + x) * 4, 255, 90, 54, Math.round(f * f * 115));
      }
    }
  }

  // White rim -> Obsidian ring -> Coral core -> White center spark
  fillCircle(rgba, size, cx, cy, size * 0.37, [255, 255, 255], 255, 1.4);
  fillCircle(rgba, size, cx, cy, size * 0.31, [24, 24, 27], 255, 1.4);
  fillCircle(rgba, size, cx, cy, size * 0.19, [255, 90, 54], 255, 1.3);
  fillCircle(rgba, size, cx, cy, size * 0.07, [255, 255, 255], 255, 1.1);

  return encodePng(size, size, rgba);
}

const PALETTE_RGB = [
  [255, 90, 54],   // 0: Coral
  [37, 99, 235],   // 1: Cobalt Blue
  [5, 150, 105],   // 2: Emerald
  [124, 58, 237],  // 3: Violet
  [217, 119, 6],   // 4: Amber
  [219, 39, 119],  // 5: Rose
];

PALETTE_RGB.forEach((rgb, idx) => {
  fs.writeFileSync(path.join(assetsDir, `pin-${idx}.png`), renderOriginBadge(84, rgb));
});
// Keep pin-origin.png as fallback alias to pin-1.png
fs.writeFileSync(path.join(assetsDir, 'pin-origin.png'), renderOriginBadge(84, PALETTE_RGB[1]));
fs.writeFileSync(path.join(assetsDir, 'pin-target.png'), renderTargetBeacon(96));

console.log('[gen:assets] Generated 6 colored origin pins + target beacon in assets/');
