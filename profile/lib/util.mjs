import { createHash } from 'node:crypto';

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const sha7 = (s) => createHash('sha1').update(String(s)).digest('hex').slice(0, 7);

export function hashStr(s) {
  let h = 0x811c9dc5;
  for (const ch of String(s)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Seeded random numbers, so the dark and light cards animate identically
// and a rebuild with the same data produces the same files.
export function rng(seed) {
  let a = typeof seed === 'number' ? seed : hashStr(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fmtNum(n) {
  if (n >= 100000) return `${Math.round(n / 1000)}k`;
  if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return n.toLocaleString('en-US');
}

export const fmtDate = (iso, year = false) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });

// An SVG image has no font metrics to ask, so layout uses average glyph widths.
export const textW = (s, size, mono = false) => [...String(s)].length * size * (mono ? 0.6 : 0.56);

export function truncate(s, max) {
  const a = [...String(s)];
  return a.length > max ? `${a.slice(0, max - 1).join('').trimEnd()}…` : String(s);
}

export function wrap(s, maxChars, maxLines) {
  const lines = [];
  let cur = '';
  for (const w of String(s).split(/\s+/).filter(Boolean)) {
    if (!cur) cur = w;
    else if (`${cur} ${w}`.length <= maxChars) cur += ` ${w}`;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length <= maxLines) return lines.map((l) => truncate(l, maxChars));
  const keep = lines.slice(0, maxLines);
  const last = keep[maxLines - 1];
  keep[maxLines - 1] = last.length >= maxChars - 1 ? truncate(last, maxChars) : `${last}…`;
  return keep;
}

function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrast(a, b) {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function mix(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

export const hex = (c) => {
  if (!c) return null;
  let h = c.startsWith('#') ? c : `#${c}`;
  if (h.length === 4) h = `#${[...h.slice(1)].map((x) => x + x).join('')}`;
  return h.toLowerCase();
};

// Brand colours are kept unless they would vanish into the card.
export function readable(color, bg, fg, min = 2.6) {
  let c = hex(color) ?? fg;
  for (let t = 0.2; contrast(c, bg) < min && t <= 1.01; t += 0.2) c = mix(hex(color), fg, t);
  return c;
}

const THEMES = {
  dark: { bg: '#0d1117', panel: '#161b22', border: '#30363d', fg: '#e6edf3', muted: '#8b949e', faint: '#6e7681' },
  light: { bg: '#ffffff', panel: '#f6f8fa', border: '#d0d7de', fg: '#1f2328', muted: '#59636e', faint: '#8c959f' },
};

// Level 0 is an empty day; level 4 is the busiest.
const PALETTES = {
  red: { dark: ['#161b22', '#4d1a1f', '#8e1f2a', '#d32f3a', '#ff5c5c'], light: ['#ebedf0', '#ffc2c0', '#ff8582', '#e5383b', '#a4161a'] },
  green: { dark: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'], light: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'] },
  blue: { dark: ['#161b22', '#0c2d6b', '#1158c7', '#388bfd', '#79c0ff'], light: ['#ebedf0', '#b6d4fe', '#6ea8fe', '#2f81f7', '#0a3069'] },
  purple: { dark: ['#161b22', '#3c1e70', '#6e40c9', '#a371f7', '#d2a8ff'], light: ['#ebedf0', '#e2d1ff', '#c297ff', '#8250df', '#512a97'] },
};

export function makeTheme(mode, palette) {
  return { mode, ...THEMES[mode], lv: (PALETTES[palette] ?? PALETTES.red)[mode] };
}

/*
 * Every card loops: build, hold, clear, pause. All animated elements share the
 * card's period and differ only in their keyframes, so the loop never drifts
 * and the build order is the same on every pass. Identical keyframes are shared.
 */
export class Timeline {
  constructor(period) {
    this.T = period;
    this.map = new Map();
  }

  pct(t) {
    return +((clamp(t, 0, this.T) / this.T) * 100).toFixed(2);
  }

  // frames: [[seconds, 'css declarations'], ...]; returns the class to put on the element.
  frames(list) {
    const sorted = [...list].sort((a, b) => a[0] - b[0]);
    const byPct = new Map();
    for (const [t, css] of sorted) byPct.set(this.pct(t), css);
    if (!byPct.has(0)) byPct.set(0, sorted[0][1]);
    if (!byPct.has(100)) byPct.set(100, sorted.at(-1)[1]);
    const body = [...byPct]
      .sort((a, b) => a[0] - b[0])
      .map(([p, css]) => `${p}%{${css}}`)
      .join('');
    if (!this.map.has(body)) this.map.set(body, `k${this.map.size}`);
    return `an ${this.map.get(body)}`;
  }

  // Appear at tin, start clearing at tout. Never put these on an element that has its
  // own transform attribute: the CSS transform would replace it.
  show(kind, tin, tout, o = {}) {
    const d = o.dur ?? 0.3;
    const out = o.out ?? 0.35;
    const on = 'opacity:1;transform:none';
    const off = 'opacity:0;transform:none';
    if (kind === 'drop') {
      const from = `opacity:0;transform:translateY(-${o.dy ?? 70}px)`;
      return this.frames([
        [0, from],
        [tin, `${from};animation-timing-function:cubic-bezier(.55,0,1,.45)`],
        [tin + d * 0.72, 'opacity:1;transform:translateY(0);animation-timing-function:ease-out'],
        [tin + d * 0.86, 'opacity:1;transform:translateY(-3px);animation-timing-function:ease-in'],
        [tin + d, on],
        [tout, on],
        [tout + out, off],
        [this.T, off],
      ]);
    }
    const from = {
      fade: 'opacity:0',
      pop: 'opacity:0;transform:scale(.25)',
      slide: `opacity:0;transform:translateX(${o.dx ?? -10}px)`,
      rise: `opacity:0;transform:translateY(${o.dy ?? 8}px)`,
    }[kind];
    return this.frames([
      [0, from],
      [tin, from],
      [tin + d, on],
      [tout, on],
      [tout + out, off],
      [this.T, off],
    ]);
  }

  // A line that draws itself (the element needs pathLength="1" stroke-dasharray="1 1").
  draw(tin, dur, tout, out = 0.35) {
    return this.frames([
      [0, 'stroke-dashoffset:1;opacity:1'],
      [tin, 'stroke-dashoffset:1;opacity:1;animation-timing-function:linear'],
      [tin + dur, 'stroke-dashoffset:0;opacity:1'],
      [tout, 'stroke-dashoffset:0;opacity:1'],
      [tout + out, 'stroke-dashoffset:0;opacity:0'],
      [this.T, 'stroke-dashoffset:0;opacity:0'],
    ]);
  }

  css() {
    let s = `.an{animation-duration:${this.T}s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:cubic-bezier(.3,.7,.4,1);transform-box:fill-box;transform-origin:center}`;
    for (const [body, name] of this.map) s += `.${name}{animation-name:${name}}@keyframes ${name}{${body}}`;
    // Without motion every card shows its finished state; .rmh hides the in-between pieces.
    s += '@media (prefers-reduced-motion:reduce){.an{animation:none!important}.rmh{display:none}}';
    return s;
  }
}

const FONTS =
  ".s{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif}" +
  ".m{font-family:ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace}";

export function svgDoc({ w, h, title, th, tl, body, defs = '', css = '' }) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">` +
    `<title>${esc(title)}</title><style>${FONTS}${tl ? tl.css() : ''}${css}</style>` +
    (defs ? `<defs>${defs}</defs>` : '') +
    `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="12" fill="${th.bg}" stroke="${th.border}"/>` +
    `${body}</svg>\n`
  );
}

export function cardTitle(th, label) {
  return (
    `<rect x="32" y="27" width="10" height="10" rx="2" fill="${th.lv[4]}"/>` +
    `<text x="52" y="36.5" class="m" font-size="12" letter-spacing="1.6" fill="${th.muted}">${esc(label.toUpperCase())}</text>`
  );
}

export function samplePill(th, rightX, cy) {
  const label = 'Sample data';
  const w = textW(label, 11) + 22;
  return (
    `<rect x="${rightX - w}" y="${cy - 10}" width="${w}" height="20" rx="10" fill="none" stroke="${th.border}"/>` +
    `<text x="${rightX - w / 2}" y="${cy + 4}" text-anchor="middle" class="s" font-size="11" fill="${th.muted}">${label}</text>`
  );
}

// A static board of empty squares, drawn once as a pattern instead of one rect per cell.
export function emptyGrid(id, x, y, cols, rows, pitch, cell, rx, color) {
  const gap = pitch - cell;
  return {
    defs: `<pattern id="${id}" x="${x}" y="${y}" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse"><rect width="${cell}" height="${cell}" rx="${rx}" fill="${color}"/></pattern>`,
    body: `<rect x="${x}" y="${y}" width="${cols * pitch - gap}" height="${rows * pitch - gap}" fill="url(#${id})"/>`,
  };
}

export function legend(th, rightX, y, size = 10) {
  const p = size + 3;
  const moreW = textW('More', 11);
  let x = rightX - moreW;
  let s = `<text x="${rightX}" y="${y + 4}" text-anchor="end" class="s" font-size="11" fill="${th.muted}">More</text>`;
  x -= 6 + 5 * p - 3;
  for (let i = 0; i < 5; i++) s += `<rect x="${x + i * p}" y="${y - size / 2}" width="${size}" height="${size}" rx="2" fill="${th.lv[i]}"/>`;
  s += `<text x="${x - 6}" y="${y + 4}" text-anchor="end" class="s" font-size="11" fill="${th.muted}">Less</text>`;
  return s;
}
