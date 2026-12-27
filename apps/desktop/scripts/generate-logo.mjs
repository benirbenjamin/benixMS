import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const SIZE = 1024;
const px = new Uint8Array(SIZE * SIZE * 4);

function set(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  const sa = a / 255;
  px[i] = Math.round(px[i] * (1 - sa) + r * sa);
  px[i + 1] = Math.round(px[i + 1] * (1 - sa) + g * sa);
  px[i + 2] = Math.round(px[i + 2] * (1 - sa) + b * sa);
  px[i + 3] = Math.max(px[i + 3], a);
}

function roundedRect(x1, y1, x2, y2, radius, r, g, b, a = 255) {
  for (let y = Math.floor(y1); y <= Math.ceil(y2); y++) {
    for (let x = Math.floor(x1); x <= Math.ceil(x2); x++) {
      let dx = 0;
      let dy = 0;
      if (x < x1 + radius) dx = x1 + radius - x;
      else if (x > x2 - radius) dx = x - (x2 - radius);
      if (y < y1 + radius) dy = y1 + radius - y;
      else if (y > y2 - radius) dy = y - (y2 - radius);
      const dist = Math.sqrt(dx * dx + dy * dy);
      const inBox = x >= x1 && x <= x2 && y >= y1 && y <= y2;
      if (!inBox || dist > radius) continue;
      const alpha = Math.round(a * Math.max(0, Math.min(1, (radius - dist) / 1.2 + 0.5)));
      set(x, y, r, g, b, alpha);
    }
  }
}

// Brand background
roundedRect(0, 0, SIZE - 1, SIZE - 1, 200, 31, 79, 230);

// Bold "B" mark
const W = [255, 255, 255];
const BLUE = [31, 79, 230];
roundedRect(280, 205, 385, 819, 40, ...W);
roundedRect(280, 205, 770, 525, 160, ...W);
roundedRect(385, 300, 665, 440, 70, ...BLUE);
roundedRect(280, 470, 820, 819, 175, ...W);
roundedRect(385, 570, 705, 715, 70, ...BLUE);

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;
ihdr[9] = 6;
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const stride = SIZE * 4 + 1;
const raw = Buffer.alloc(stride * SIZE);
for (let y = 0; y < SIZE; y++) {
  raw[y * stride] = 0;
  for (let x = 0; x < SIZE * 4; x++) raw[y * stride + 1 + x] = px[y * SIZE * 4 + x];
}

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'app-icon.png');
writeFileSync(out, png);
console.log('wrote', out, png.length, 'bytes');