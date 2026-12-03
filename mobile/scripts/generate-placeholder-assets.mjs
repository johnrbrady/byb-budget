/**
 * Placeholder icon and splash art for BYB Budget.
 *
 * Replace the PNGs in assets/images with the real bowl-and-bands mark when it
 * is ready, or edit the colours below and run `npm run assets:placeholders`.
 * These drawings are generated in the repo so the app builds without a design
 * tool. They are not the shipping brand mark.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'images');

const SAGE = [0x4f, 0x79, 0x42, 0xff];
const PAPER = [0xf7, 0xf8, 0xf6, 0xff];
const CLEAR = [0, 0, 0, 0];
const WHITE = [0xff, 0xff, 0xff, 0xff];

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let i = 0; i < 8; i += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    rgba.copy(raw, row + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function paint(width, height, pixel) {
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = pixel(x, y, width, height);
      const i = (y * width + x) * 4;
      rgba[i] = r;
      rgba[i + 1] = g;
      rgba[i + 2] = b;
      rgba[i + 3] = a;
    }
  }
  return rgba;
}

function inCircle(x, y, cx, cy, radius) {
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function inCapsule(x, y, left, top, width, height) {
  const radius = height / 2;
  const cy = top + radius;
  if (y < top || y >= top + height) return false;
  if (x >= left + radius && x < left + width - radius) return true;
  return inCircle(x, y, left + radius, cy, radius) || inCircle(x, y, left + width - radius, cy, radius);
}

/**
 * Green disc with three paper bands. `knockout` paints the bands transparent
 * so the Android monochrome icon stays a single colour.
 */
function mark(background, disc, band, { knockout = false } = {}) {
  return (x, y, width, height) => {
    const cx = (width - 1) / 2;
    const cy = (height - 1) / 2;
    const radius = width * 0.3;
    const barWidth = width * 0.32;
    const barHeight = width * 0.045;
    const gap = width * 0.028;
    const left = cx - barWidth / 2;
    const stack = barHeight * 3 + gap * 2;
    const top0 = cy - stack / 2;
    let onBar = false;
    for (let i = 0; i < 3; i += 1) {
      if (inCapsule(x + 0.5, y + 0.5, left, top0 + i * (barHeight + gap), barWidth, barHeight)) onBar = true;
    }
    if (onBar) return knockout ? CLEAR : band;
    if (inCircle(x, y, cx, cy, radius)) return disc;
    return background;
  };
}

function write(name, width, height, pixel) {
  const file = join(OUT, name);
  writeFileSync(file, encodePng(width, height, paint(width, height, pixel)));
  console.log(file);
}

write('icon.png', 1024, 1024, mark(PAPER, SAGE, PAPER));
write('splash-icon.png', 1024, 1024, mark(CLEAR, SAGE, PAPER));
write('android-icon-foreground.png', 1024, 1024, mark(CLEAR, SAGE, PAPER));
write('android-icon-monochrome.png', 1024, 1024, mark(CLEAR, WHITE, CLEAR, { knockout: true }));
write('favicon.png', 48, 48, mark(PAPER, SAGE, PAPER));
