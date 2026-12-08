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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter None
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

function renderCirclePin(size, outerRgb, ringRgb, innerRgb) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const rOuter = size * 0.44;
  const rRing = size * 0.36;
  const rInner = size * 0.2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      const offset = (y * size + x) * 4;
      let rgb = null;
      let alpha = 0;

      if (dist <= rInner) {
        rgb = innerRgb;
        alpha = 255;
      } else if (dist <= rRing) {
        rgb = ringRgb;
        alpha = 255;
      } else if (dist <= rOuter) {
        rgb = outerRgb;
        const edge = rOuter - dist;
        alpha = edge < 1.2 ? Math.max(0, Math.round((edge / 1.2) * 255)) : 255;
      }

      if (rgb && alpha > 0) {
        rgba[offset] = rgb[0];
        rgba[offset + 1] = rgb[1];
        rgba[offset + 2] = rgb[2];
        rgba[offset + 3] = alpha;
      }
    }
  }
  return encodePng(size, size, rgba);
}

// Emerald/White origin pin (48x48)
const originPng = renderCirclePin(48, [16, 185, 129], [255, 255, 255], [16, 185, 129]);
fs.writeFileSync(path.join(assetsDir, 'pin-origin.png'), originPng);

// Dark Slate / Emerald core target pin (48x48)
const targetPng = renderCirclePin(48, [15, 23, 42], [255, 255, 255], [16, 185, 129]);
fs.writeFileSync(path.join(assetsDir, 'pin-target.png'), targetPng);

console.log('[gen:assets] Generated pin-origin.png and pin-target.png in apps/miniprogram/miniprogram/assets/');
