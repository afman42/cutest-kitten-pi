import fs from 'node:fs';
import zlib from 'node:zlib';

const W = 1024, H = 1024, pixels = Buffer.alloc(W * H * 4);
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function mix(a, b, t) { return a.map((v, i) => v + (b[i] - v) * t); }
function put(x, y, color, alpha = 1) {
  if (x < 0 || y < 0 || x >= W || y >= H || alpha <= 0) return;
  const i = (y * W + x) * 4, a = Math.min(1, alpha);
  pixels[i] = clamp(pixels[i] * (1 - a) + color[0] * a);
  pixels[i + 1] = clamp(pixels[i + 1] * (1 - a) + color[1] * a);
  pixels[i + 2] = clamp(pixels[i + 2] * (1 - a) + color[2] * a);
  pixels[i + 3] = 255;
}

function ellipse(cx, cy, rx, ry, inner, outer = inner, alpha = 1) {
  const x0 = Math.max(0, Math.floor(cx - rx - 2)), x1 = Math.min(W - 1, Math.ceil(cx + rx + 2));
  const y0 = Math.max(0, Math.floor(cy - ry - 2)), y1 = Math.min(H - 1, Math.ceil(cy + ry + 2));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.sqrt(((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2);
    const coverage = smooth(1.015, 0.985, d);
    if (coverage <= 0) continue;
    const t = Math.min(1, d);
    put(x, y, mix(inner, outer, t), alpha * coverage);
  }
}

function line(x1, y1, x2, y2, width, color, alpha = 1) {
  const r = width / 2, dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
  const x0 = Math.max(0, Math.floor(Math.min(x1, x2) - r - 2)), x1b = Math.min(W - 1, Math.ceil(Math.max(x1, x2) + r + 2));
  const y0 = Math.max(0, Math.floor(Math.min(y1, y2) - r - 2)), y1b = Math.min(H - 1, Math.ceil(Math.max(y1, y2) + r + 2));
  for (let y = y0; y <= y1b; y++) for (let x = x0; x <= x1b; x++) {
    const t = len2 ? Math.max(0, Math.min(1, ((x + 0.5 - x1) * dx + (y + 0.5 - y1) * dy) / len2)) : 0;
    const dist = Math.hypot(x + 0.5 - x1 - t * dx, y + 0.5 - y1 - t * dy);
    const coverage = smooth(r + 0.8, r - 0.8, dist);
    if (coverage > 0) put(x, y, color, alpha * coverage);
  }
}

function poly(points, fill, alpha = 1, edge = null, edgeWidth = 1) {
  const x0 = Math.max(0, Math.floor(Math.min(...points.map(p => p[0])) - 2)), x1 = Math.min(W - 1, Math.ceil(Math.max(...points.map(p => p[0])) + 2));
  const y0 = Math.max(0, Math.floor(Math.min(...points.map(p => p[1])) - 2)), y1 = Math.min(H - 1, Math.ceil(Math.max(...points.map(p => p[1])) + 2));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + 0.5, py = y + 0.5;
    let inside = false, minDist = Infinity;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, ay] = points[j], [bx, by] = points[i], dx = bx - ax, dy = by - ay;
      if ((ay > py) !== (by > py) && px < (dx * (py - ay)) / (dy || 1e-9) + ax) inside = !inside;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
      minDist = Math.min(minDist, Math.hypot(px - ax - t * dx, py - ay - t * dy));
    }
    const coverage = smooth(0.9, -0.9, inside ? -minDist : minDist);
    if (coverage > 0) put(x, y, fill, alpha * coverage);
    if (edge && minDist < edgeWidth + 1) put(x, y, edge, alpha * smooth(edgeWidth + 0.8, edgeWidth - 0.8, minDist));
  }
}

function arc(cx, cy, rx, ry, start, end, color, width, alpha = 1, segments = 48) {
  let px = cx + Math.cos(start) * rx, py = cy + Math.sin(start) * ry;
  for (let i = 1; i <= segments; i++) {
    const t = start + (end - start) * i / segments, nx = cx + Math.cos(t) * rx, ny = cy + Math.sin(t) * ry;
    line(px, py, nx, ny, width, color, alpha); px = nx; py = ny;
  }
}

// Gentle peach-to-cream daylight, a soft halo, and fixed-seed fine paper grain.
let seed = 0x4b1771;
for (let y = 0; y < H; y++) {
  const t = y / (H - 1), base = mix([247, 190, 170], [255, 244, 218], smooth(0, 1, t));
  for (let x = 0; x < W; x++) {
    const halo = Math.max(0, 1 - Math.hypot((x - 512) / 480, (y - 478) / 420));
    const lift = halo * halo * 12;
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    const grain = ((seed >>> 0) % 5) - 2;
    const i = (y * W + x) * 4;
    pixels[i] = clamp(base[0] + lift + grain); pixels[i + 1] = clamp(base[1] + lift + grain);
    pixels[i + 2] = clamp(base[2] + lift + grain); pixels[i + 3] = 255;
  }
}

// A few blurred-looking, translucent bokeh lights.
ellipse(173, 224, 39, 39, [255, 249, 222], [255, 249, 222], 0.35);
ellipse(851, 286, 25, 25, [255, 255, 239], [255, 255, 239], 0.39);
ellipse(848, 789, 35, 35, [255, 250, 224], [255, 250, 224], 0.28);
ellipse(197, 710, 19, 19, [255, 255, 239], [255, 255, 239], 0.35);
ellipse(746, 180, 11, 11, [255, 255, 244], [255, 255, 244], 0.4);

// A round blush-colored cushion anchors the little sitter.
ellipse(514, 879, 285, 82, [245, 166, 152], [207, 115, 120]);
ellipse(514, 855, 254, 50, [255, 211, 190], [235, 153, 146], 0.7);
arc(514, 878, 226, 49, 0.18, 2.95, [255, 225, 204], 4, 0.58, 36);

// Kitten body, round haunches, and soft bib.
ellipse(511, 759, 165, 173, [255, 222, 177], [208, 126, 79]);
ellipse(506, 778, 103, 133, [255, 241, 212], [250, 205, 160], 0.94);
ellipse(411, 835, 60, 69, [255, 220, 173], [231, 163, 111]);
ellipse(612, 835, 60, 69, [255, 220, 173], [231, 163, 111]);
ellipse(482, 910, 61, 25, [255, 230, 199], [246, 195, 158]);
ellipse(551, 910, 61, 25, [255, 230, 199], [246, 195, 158]);

// Ears sit behind the head; each pink inner ear is inset from its gold rim.
poly([[340, 388], [326, 158], [491, 316]], [222, 151, 99], 1, [200, 119, 78], 2);
poly([[359, 330], [348, 207], [438, 320]], [245, 156, 145], 0.94);
poly([[554, 316], [694, 159], [687, 395]], [222, 151, 99], 1, [200, 119, 78], 2);
poly([[586, 318], [675, 207], [664, 341]], [245, 156, 145], 0.94);

// Oversized, softly shaded head.
ellipse(512, 481, 233, 226, [255, 226, 184], [208, 126, 73]);
ellipse(512, 466, 210, 202, [255, 236, 202], [242, 183, 126], 0.75);
ellipse(512, 646, 108, 38, [255, 226, 187], [253, 212, 178], 0.66);

// Forehead tabby marks: three soft curved stripes and delicate temple marks.
line(482, 293, 470, 327, 11, [191, 111, 67], 0.68);
line(512, 282, 512, 324, 12, [191, 111, 67], 0.7);
line(542, 293, 554, 327, 11, [191, 111, 67], 0.68);
line(321, 468, 343, 480, 8, [197, 120, 77], 0.53);
line(313, 493, 339, 500, 7, [197, 120, 77], 0.47);
line(680, 480, 704, 467, 8, [197, 120, 77], 0.53);
line(681, 501, 708, 493, 7, [197, 120, 77], 0.47);

// A restrained veil of hand-placed fur strokes gives the warm head and body a tactile finish.
const fur = [239, 175, 119];
for (let j = 0; j < 18; j++) {
  const y = 353 + j * 15 + Math.sin(j * 1.7) * 4;
  const bend = Math.sin(j * 2.3) * 8;
  line(346 + bend, y, 366 + bend, y - 8, 2.5, fur, 0.22);
  line(678 - bend, y + 4, 658 - bend, y - 4, 2.5, fur, 0.22);
}
for (let j = 0; j < 13; j++) {
  const x = 409 + j * 16;
  const y = 625 + Math.sin(j * 1.9) * 8;
  line(x, y, x - 7, y + 14, 2.5, [224, 148, 91], 0.18);
}
for (let j = 0; j < 12; j++) {
  const x = 430 + j * 15;
  line(x, 752 + Math.sin(j * 1.4) * 7, x + 5, 775 + Math.sin(j * 1.4) * 7, 3, [215, 135, 84], 0.2);
}
ellipse(458, 375, 50, 35, [255, 246, 222], [255, 246, 222], 0.14);

// Big dark, warm-brown eyes with amber irises, deep pupils, and glossy catchlights.
ellipse(421, 480, 61, 74, [255, 249, 227], [241, 217, 186]);
ellipse(603, 480, 61, 74, [255, 249, 227], [241, 217, 186]);
ellipse(423, 483, 48, 61, [139, 86, 57], [63, 43, 44]);
ellipse(601, 483, 48, 61, [139, 86, 57], [63, 43, 44]);
ellipse(424, 489, 32, 47, [57, 44, 48], [30, 29, 38]);
ellipse(600, 489, 32, 47, [57, 44, 48], [30, 29, 38]);
ellipse(405, 459, 17, 20, [255, 255, 250], [255, 255, 250], 0.98);
ellipse(583, 459, 17, 20, [255, 255, 250], [255, 255, 250], 0.98);
ellipse(438, 506, 8, 10, [255, 224, 184], [255, 224, 184], 0.93);
ellipse(614, 506, 8, 10, [255, 224, 184], [255, 224, 184], 0.93);
ellipse(445, 474, 6, 7, [255, 255, 255], [255, 255, 255], 0.85);
ellipse(627, 474, 6, 7, [255, 255, 255], [255, 255, 255], 0.85);

// Blushing cheeks, tiny pink nose, and a quiet, happy kitten mouth.
ellipse(354, 568, 46, 25, [246, 166, 157], [245, 164, 158], 0.39);
ellipse(670, 568, 46, 25, [246, 166, 157], [245, 164, 158], 0.39);
poly([[495, 547], [529, 547], [512, 568]], [229, 125, 131]);
ellipse(512, 550, 12, 5, [247, 170, 170], [229, 125, 131], 0.8);
line(512, 567, 512, 581, 4, [127, 76, 73], 0.8);
line(512, 580, 495, 589, 4, [127, 76, 73], 0.74);
line(512, 580, 529, 589, 4, [127, 76, 73], 0.74);
ellipse(512, 592, 14, 8, [232, 140, 146], [220, 114, 130], 0.6);

// Whiskers, light and delicate so they frame rather than obscure the face.
for (const [x1, y1, x2, y2] of [[361, 574, 262, 555], [358, 587, 255, 588], [365, 598, 272, 620], [663, 574, 762, 555], [666, 587, 769, 588], [659, 598, 752, 620]])
  line(x1, y1, x2, y2, 3, [255, 248, 226], 0.83);

// One lifted foreleg reaches toward a large, airy soap bubble.
line(612, 726, 685, 649, 52, [234, 169, 113]);
line(618, 718, 681, 651, 30, [255, 221, 175], 0.85);
ellipse(697, 636, 39, 34, [255, 224, 180], [228, 153, 99]);
ellipse(698, 628, 28, 24, [255, 234, 196], [245, 190, 142]);
for (const x of [683, 698, 713]) ellipse(x, 610, 7, 5, [248, 166, 163], [234, 130, 137], 0.83);

ellipse(404, 438, 43, 7, [255, 250, 230], [255, 250, 230], 0.18);
ellipse(586, 438, 43, 7, [255, 250, 230], [255, 250, 230], 0.18);

// Transparent, pearly bubble with a delicate iridescent rim and broad colour arcs.
ellipse(798, 505, 105, 105, [255, 248, 240], [194, 228, 244], 0.12);
ellipse(798, 505, 101, 101, [255, 248, 240], [224, 204, 242], 0.11);
arc(798, 505, 103, 103, -2.75, -0.42, [255, 255, 250], 6, 0.79, 52);
arc(798, 505, 99, 99, -0.32, 1.28, [249, 180, 199], 5, 0.7, 40);
arc(798, 505, 100, 100, 1.35, 2.72, [166, 218, 221], 5, 0.73, 35);
arc(798, 505, 100, 100, 2.75, 3.52, [224, 191, 239], 5, 0.68, 22);
ellipse(754, 435, 20, 8, [255, 255, 255], [255, 255, 255], 0.82);
ellipse(749, 450, 7, 7, [255, 255, 255], [255, 255, 255], 0.75);
ellipse(842, 569, 15, 5, [255, 255, 255], [255, 255, 255], 0.51);

// A tiny butterfly sits at the tip of the kitten's right ear: the fresh little detail.
ellipse(686, 165, 8, 15, [255, 214, 164], [239, 148, 161], 0.96);
ellipse(704, 164, 8, 15, [193, 198, 244], [243, 149, 171], 0.96);
ellipse(695, 173, 3, 11, [131, 88, 101], [131, 88, 101]);
line(694, 162, 689, 153, 2, [131, 88, 101], 0.8);
line(696, 162, 701, 153, 2, [131, 88, 101], 0.8);
ellipse(688, 157, 2, 2, [255, 255, 245], [255, 255, 245]);
ellipse(702, 156, 2, 2, [255, 255, 245], [255, 255, 245]);

// Real PNG: RGBA8, Paeth-filtered rows, zlib IDAT, and CRC-32 on every chunk.
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const name = Buffer.from(type), out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); name.copy(out, 4); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length); return out;
}
function paeth(a, b, c) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  const row = y * (1 + W * 4), source = y * W * 4; raw[row] = 4;
  for (let i = 0; i < W * 4; i++) {
    const left = i >= 4 ? pixels[source + i - 4] : 0, up = y ? pixels[source - W * 4 + i] : 0;
    const upperLeft = y && i >= 4 ? pixels[source - W * 4 + i - 4] : 0;
    raw[row + 1 + i] = (pixels[source + i] - paeth(left, up, upperLeft)) & 255;
  }
}
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
if (W > 1024 || H > 1024) throw new Error('Image dimensions exceed 1024×1024');
if (png.length > 1048576) throw new Error(`PNG exceeds 1 MiB: ${png.length} bytes`);
fs.mkdirSync('/output', { recursive: true });
fs.writeFileSync('/output/entry.png', png);
console.log(`${png.length} bytes — ${W}×${H}`);
