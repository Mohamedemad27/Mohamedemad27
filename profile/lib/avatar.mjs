import { existsSync, readFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { clamp } from './util.mjs';

/*
 * Turns the photo into an n×n grid of contribution levels (0–4).
 * Darker parts of the photo become busier squares, so a plain light
 * background drops out and the face is drawn in squares.
 */
export function avatarLevels(file, opts = {}, n = 40) {
  let ink;
  let source = 'placeholder';
  if (file && existsSync(file)) {
    ink = fromPhoto(file, opts.crop ?? {}, n, opts.ignoreSaturatedAbove);
    source = 'photo';
  } else {
    ink = placeholder(n);
  }
  const levels = keepMainShapes(quantize(ink, n, opts), n, opts.minShare ?? 0.04);
  // On a dark page the same drawing can glow instead: light skin bright, dark hair dim.
  const glow = levels.map((l) => (l === 0 ? 0 : 5 - l));
  return { levels, glow, source };
}

// Keeps the person and drops stray specks and small shapes from the background:
// any group of touching squares smaller than minShare of all lit squares is cleared.
function keepMainShapes(levels, n, minShare) {
  const seen = new Uint8Array(n * n);
  const lit = levels.filter(Boolean).length;
  const out = [...levels];
  for (let start = 0; start < n * n; start++) {
    if (!levels[start] || seen[start]) continue;
    const group = [start];
    seen[start] = 1;
    for (let k = 0; k < group.length; k++) {
      const x = group[k] % n;
      const y = Math.floor(group[k] / n);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          const j = yy * n + xx;
          if (xx >= 0 && xx < n && yy >= 0 && yy < n && levels[j] && !seen[j]) {
            seen[j] = 1;
            group.push(j);
          }
        }
      }
    }
    if (group.length < Math.max(3, lit * minShare)) for (const j of group) out[j] = 0;
  }
  return fillHoles(out, n);
}

// The brightest highlights on a face fall below the background cut and leave holes.
// An empty square that the background cannot reach from the edge is inside the
// person, so it becomes the lightest level instead.
function fillHoles(levels, n) {
  const outside = new Uint8Array(n * n);
  const queue = [];
  for (let i = 0; i < n; i++) {
    for (const j of [i, (n - 1) * n + i, i * n, i * n + n - 1]) {
      if (!levels[j] && !outside[j]) {
        outside[j] = 1;
        queue.push(j);
      }
    }
  }
  for (let k = 0; k < queue.length; k++) {
    const x = queue[k] % n;
    const y = Math.floor(queue[k] / n);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx;
      const yy = y + dy;
      const j = yy * n + xx;
      if (xx >= 0 && xx < n && yy >= 0 && yy < n && !levels[j] && !outside[j]) {
        outside[j] = 1;
        queue.push(j);
      }
    }
  }
  return levels.map((l, j) => (l || outside[j] ? l : 1));
}

// ignoreSat: a strong, bright background colour (above this HSV saturation) counts as empty,
// for photos that are not on a plain light background.
function fromPhoto(file, crop, n, ignoreSat) {
  const img = jpeg.decode(readFileSync(file), {
    useTArray: true,
    formatAsRGBA: true,
    maxMemoryUsageInMB: 1024,
    maxResolutionInMP: 200,
  });
  const { width: w, height: h, data } = img;
  const o = orientation(img.exifBuffer);
  // Phone photos are often stored sideways with an EXIF note saying how to turn them.
  const W = o >= 5 ? h : w;
  const H = o >= 5 ? w : h;
  const toRaw = (x, y) => {
    switch (o) {
      case 2: return [w - 1 - x, y];
      case 3: return [w - 1 - x, h - 1 - y];
      case 4: return [x, h - 1 - y];
      case 5: return [y, x];
      case 6: return [y, h - 1 - x];
      case 7: return [w - 1 - y, h - 1 - x];
      case 8: return [w - 1 - y, x];
      default: return [x, y];
    }
  };
  const side = Math.min(W, H) * clamp(crop.size ?? 1, 0.05, 1);
  const cx = clamp((crop.x ?? 0.5) * W, side / 2, W - side / 2);
  const cy = clamp((crop.y ?? 0.5) * H, side / 2, H - side / 2);
  const x0 = cx - side / 2;
  const y0 = cy - side / 2;
  const step = side / n;
  const k = 8;
  const ink = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let a = 0; a < k; a++) {
        for (let b = 0; b < k; b++) {
          const x = clamp(Math.floor(x0 + (i + (a + 0.5) / k) * step), 0, W - 1);
          const y = clamp(Math.floor(y0 + (j + (b + 0.5) / k) * step), 0, H - 1);
          const [u, v] = toRaw(x, y);
          const p = (v * w + u) * 4;
          const [r, g, b2] = [data[p], data[p + 1], data[p + 2]];
          if (ignoreSat) {
            const max = Math.max(r, g, b2);
            const sat = max ? (max - Math.min(r, g, b2)) / max : 0;
            if (sat > ignoreSat && max > 115) {
              sum += 1;
              continue;
            }
          }
          sum += (0.2126 * r + 0.7152 * g + 0.0722 * b2) / 255;
        }
      }
      ink[j * n + i] = 1 - sum / (k * k);
    }
  }
  return ink;
}

function orientation(exif) {
  if (!exif) return 1;
  const b = Buffer.from(exif);
  let o = b.indexOf('II*\0', 0, 'latin1');
  let le = true;
  if (o < 0) {
    o = b.indexOf('MM\0*', 0, 'latin1');
    le = false;
  }
  if (o < 0) return 1;
  const u16 = (p) => (le ? b.readUInt16LE(o + p) : b.readUInt16BE(o + p));
  const u32 = (p) => (le ? b.readUInt32LE(o + p) : b.readUInt32BE(o + p));
  try {
    const ifd = u32(4);
    for (let i = 0, count = u16(ifd); i < count; i++) {
      const e = ifd + 2 + i * 12;
      if (u16(e) === 0x0112) return u16(e + 8);
    }
  } catch {
    // A damaged EXIF block just means "draw it as stored".
  }
  return 1;
}

// Used until profile/avatar.jpg exists: a simple head-and-shoulders figure.
function placeholder(n) {
  const ink = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n;
      const v = (y + 0.5) / n;
      const head = ((u - 0.5) / 0.2) ** 2 + ((v - 0.42) / 0.25) ** 2;
      const body = ((u - 0.5) / 0.4) ** 2 + ((v - 1.04) / 0.3) ** 2;
      let d = 0;
      if (body < 1) d = 0.85 - 0.3 * body;
      if (head < 1) {
        d = 0.35;
        if (v < 0.3 || (head > 0.75 && v < 0.43)) d = 0.95;
        if (Math.abs(v - 0.43) < 0.025 && Math.abs(Math.abs(u - 0.5) - 0.08) < 0.028) d = 0.95;
        if (Math.abs(v - 0.55) < 0.018 && Math.abs(u - 0.5) < 0.055) d = 0.7;
      }
      ink[y * n + x] = d;
    }
  }
  return ink;
}

// opts.sharpen: how much to bring out edges (0 = none).
// opts.floor: ink below this (0–1, before stretching) is always an empty square,
// which clears a textured or off-white background.
function quantize(ink, n, opts = {}) {
  const amount = opts.sharpen ?? 0.7;
  // Sharpen a little so eyes and mouth survive the 40×40 grid, then stretch the levels.
  const sharp = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let s = 0;
      let c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy >= 0 && yy < n && xx >= 0 && xx < n) {
            s += ink[yy * n + xx];
            c++;
          }
        }
      }
      const d = ink[y * n + x];
      sharp[y * n + x] = d < (opts.floor ?? 0) ? 0 : d + amount * (d - s / c);
    }
  }
  const sorted = [...sharp].sort((a, b) => a - b);
  const lo = Math.max(sorted[Math.floor(0.03 * (sorted.length - 1))], opts.floor ?? 0);
  const hi = sorted[Math.floor(0.995 * (sorted.length - 1))];
  const cuts = [0.16, 0.36, 0.56, 0.76];
  return Array.from(sharp, (s) => {
    // gamma below 1 lifts the midtones, so light skin still gets squares.
    const v = clamp((s - lo) / Math.max(hi - lo, 1e-3), 0, 1) ** (opts.gamma ?? 1);
    return cuts.filter((t) => v >= t).length;
  });
}
