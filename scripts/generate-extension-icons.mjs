import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

/**
 * Generates crisp GrowthAgents PNG icons (16x16, 48x48, 128x128) using Node's built-in zlib.
 * Design: Rounded blue diamond (#3b82f6 -> #2563eb) with a clean white center dot.
 */

const OUT_DIR = path.resolve(import.meta.dirname, "../extension/icons");
fs.mkdirSync(OUT_DIR, { recursive: true });

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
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

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const half = (size - 1) / 2;
  const scale = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Normalized coordinates in [-1, 1]
      const nx = (x - half) / scale;
      const ny = (y - half) / scale;
      // Rotate 45 degrees so diamond becomes a rounded square
      const rx = (nx + ny) * 0.70710678;
      const ry = (ny - nx) * 0.70710678;

      // Signed distance to rounded square (half-size 0.58, corner radius 0.16)
      const b = 0.58;
      const r = 0.16;
      const qx = Math.abs(rx) - (b - r);
      const qy = Math.abs(ry) - (b - r);
      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const inside = Math.min(Math.max(qx, qy), 0);
      const sdDiamond = outside + inside - r;

      // Anti-aliased alpha for diamond
      const aa = 2.0 / size;
      const diamondAlpha = Math.max(0, Math.min(1, 0.5 - sdDiamond / aa));

      const idx = (y * size + x) * 4;
      if (diamondAlpha <= 0) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
        continue;
      }

      // Blue gradient (#3b82f6 top-left -> #2563eb bottom-right)
      const t = Math.max(0, Math.min(1, (nx + ny + 1.4) / 2.8));
      let cr = 59 + (37 - 59) * t;
      let cg = 130 + (99 - 130) * t;
      let cb = 246 + (235 - 246) * t;

      // White center circle (radius 0.23)
      const sdDot = Math.hypot(nx, ny) - 0.23;
      const dotAlpha = Math.max(0, Math.min(1, 0.5 - sdDot / aa));
      cr = cr * (1 - dotAlpha) + 255 * dotAlpha;
      cg = cg * (1 - dotAlpha) + 255 * dotAlpha;
      cb = cb * (1 - dotAlpha) + 255 * dotAlpha;

      rgba[idx] = Math.round(cr);
      rgba[idx + 1] = Math.round(cg);
      rgba[idx + 2] = Math.round(cb);
      rgba[idx + 3] = Math.round(diamondAlpha * 255);
    }
  }

  return encodePng(size, size, rgba);
}

for (const size of [16, 48, 128]) {
  const outPath = path.join(OUT_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, renderIcon(size));
  console.log(`Generated ${outPath}`);
}
