// Genera le icone PNG PWA (192/512/maskable/apple-touch) con la palette
// Pedale Bellariese, senza dipendenze e senza binari nel repo: gira a ogni
// build (prebuild). Encoder PNG minimo (zlib di Node) + disegno per-pixel:
// gradiente blu notte, linea "pulse" verde PB, punto finale. Deterministico.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
export function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 bit, RGBA
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0; // filtro None
    rgba.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) => c1.map((v, i) => Math.round(lerp(v, c2[i], t)));
// Colori Pedale Bellariese: blu notte→petrolio, accento verde PB.
const BG_A = [0, 19, 25];     // #001319
const BG_B = [7, 50, 62];     // #07323e
const VOLT = [0, 250, 188];   // #00FABC

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1; const dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  const ex = px - (x1 + t * dx); const ey = py - (y1 + t * dy);
  return Math.hypot(ex, ey);
}

/** Icona quadrata: maskable = fondo pieno e pulse nella safe zone centrale. */
export function drawIcon(size, { maskable = false } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const pad = maskable ? 0.20 : 0.13; // frazione di margine per la linea
  const x0 = size * pad; const x1 = size * (1 - pad);
  const midY = size * 0.56;
  // Punti della linea pulse in coordinate normalizzate sul riquadro utile.
  const pts = [[0, 0], [0.16, 0], [0.26, -0.30], [0.40, 0.34], [0.52, -0.12], [0.62, 0], [0.82, 0]]
    .map(([fx, fy]) => [x0 + fx * (x1 - x0), midY + fy * size]);
  const dot = [x0 + 0.93 * (x1 - x0), midY];
  const halfStroke = size * 0.030;
  const radius = maskable ? 0 : size * 0.22;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // Angoli arrotondati (solo icone "any"): fuori = trasparente.
      if (radius > 0) {
        const cx = Math.max(radius, Math.min(size - radius, x));
        const cy = Math.max(radius, Math.min(size - radius, y));
        if (Math.hypot(x - cx, y - cy) > radius) { rgba[i + 3] = 0; continue; }
      }
      const t = (x + y) / (2 * size);
      let [r, g, b] = mix(BG_A, BG_B, t);
      let d = Math.hypot(x - dot[0], y - dot[1]) - size * 0.036;
      for (let s = 0; s < pts.length - 1; s++) {
        d = Math.min(d, distToSegment(x, y, pts[s][0], pts[s][1], pts[s + 1][0], pts[s + 1][1]) - halfStroke);
      }
      if (d < 1) { // antialiasing sul bordo della linea
        const a = Math.max(0, Math.min(1, 0.5 - d));
        [r, g, b] = mix([r, g, b], VOLT, a);
      }
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
    }
  }
  return encodePng(size, size, rgba);
}

export const ICON_FILES = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-512.png', 512, { maskable: true }],
  ['apple-touch-icon.png', 180, { maskable: true }]
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
  mkdirSync(publicDir, { recursive: true });
  for (const [name, size, opts] of ICON_FILES) writeFileSync(join(publicDir, name), drawIcon(size, opts));
  console.log('icone PWA generate:', ICON_FILES.map(([n]) => n).join(', '));
}
