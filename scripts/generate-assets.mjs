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

function renderSoftDotPin(size, coreRgb, haloRgb) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const rHalo = size * 0.46;
  const rWhite = size * 0.34;
  const rCore = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      const offset = (y * size + x) * 4;

      if (dist <= rCore) {
        const edge = rCore - dist;
        const t = edge < 1.2 ? Math.max(0, edge / 1.2) : 1;
        rgba[offset] = Math.round(coreRgb[0] * t + 255 * (1 - t));
        rgba[offset + 1] = Math.round(coreRgb[1] * t + 255 * (1 - t));
        rgba[offset + 2] = Math.round(coreRgb[2] * t + 255 * (1 - t));
        rgba[offset + 3] = 255;
      } else if (dist <= rWhite) {
        const edge = rWhite - dist;
        const alpha = edge < 1.2 ? Math.max(0, Math.round((edge / 1.2) * 255)) : 255;
        rgba[offset] = 255;
        rgba[offset + 1] = 255;
        rgba[offset + 2] = 255;
        rgba[offset + 3] = alpha;
      } else if (dist <= rHalo) {
        const fade = 1 - (dist - rWhite) / (rHalo - rWhite);
        rgba[offset] = haloRgb[0];
        rgba[offset + 1] = haloRgb[1];
        rgba[offset + 2] = haloRgb[2];
        rgba[offset + 3] = Math.round(fade * fade * 96);
      }
    }
  }
  return encodePng(size, size, rgba);
}

// Clean cobalt-indigo dot with soft halo for origins (72x72)
const originPng = renderSoftDotPin(72, [59, 130, 246], [59, 130, 246]);
fs.writeFileSync(path.join(assetsDir, 'pin-origin.png'), originPng);

// Warm coral-orange target beacon with glow halo (84x84)
const targetPng = renderSoftDotPin(84, [255, 90, 54], [255, 90, 54]);
fs.writeFileSync(path.join(assetsDir, 'pin-target.png'), targetPng);

console.log('[gen:assets] Generated refined C-end pin-origin.png and pin-target.png');
