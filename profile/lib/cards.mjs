import * as simpleIcons from 'simple-icons';
import { layoutLine } from './font.mjs';
import {
  Timeline, svgDoc, cardTitle, samplePill, emptyGrid, legend, esc, rng, clamp, sha7, hashStr,
  fmtNum, fmtDate, textW, truncate, wrap, readable, hex,
} from './util.mjs';

const W = 840;

/* ───────────────────────── Header: portrait + name ───────────────────────── */

const NAME_W = 456;

export function nameLines(cfg) {
  if (Array.isArray(cfg.nameLines) && cfg.nameLines.length) return cfg.nameLines.slice(0, 2).map(String);
  const name = String(cfg.name ?? '').trim();
  if ((layoutLine(name).cols + 2) * 9 <= NAME_W || !name.includes(' ')) return [name];
  const words = name.split(/\s+/);
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const m = Math.max(...lines.map((l) => layoutLine(l).cols));
    if (!best || m < best.m) best = { m, lines };
  }
  return best.lines;
}

export function header(ctx) {
  const { cfg, th, avatar, data } = ctx;
  const tl = new Timeline(13);
  const H = 344;
  const N = 40;
  const P = 7;
  const C = 6;
  const px = 32;
  const py = 32;
  let defs = '';
  let body = '';

  // Portrait: an empty 40×40 board, then the photo's squares light up top to bottom.
  const R = rng('portrait');
  const pe = emptyGrid('pe', px, py, N, N, P, C, 1, th.lv[0]);
  defs += pe.defs;
  body += pe.body;
  const groups = new Map();
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const lv = avatar[y * N + x];
      if (!lv) continue;
      const q = Math.round(clamp(0.7 * (y / N) + 0.3 * R(), 0, 1) * 23);
      const key = `${q}|${lv}`;
      if (!groups.has(key)) groups.set(key, { q, lv, d: '' });
      groups.get(key).d += `M${px + x * P} ${py + y * P}h${C}v${C}h-${C}z`;
      ctx.sq.n++;
    }
  }
  for (const g of [...groups.values()].sort((a, b) => a.q - b.q || a.lv - b.lv)) {
    const cls = tl.show('fade', 0.3 + (g.q / 23) * 2.6, 10.2 + (g.q / 23) * 1.0, { dur: 0.25 });
    body += `<path class="${cls}" fill="${th.lv[g.lv]}" d="${g.d}"/>`;
  }

  // Name: a random contribution graph whose right squares light up to spell it.
  const lines = nameLines(cfg).map((l) => l.toUpperCase());
  const laid = lines.map(layoutLine);
  const maxCols = Math.max(1, ...laid.map((l) => l.cols));
  const rx0 = 352;
  const pitch = clamp(Math.floor(NAME_W / (maxCols + 2)), 6, 15);
  const cell = pitch - (pitch >= 11 ? 3 : 2);
  const crx = cell >= 9 ? 2 : 1;
  const cols = Math.floor((NAME_W + pitch - cell) / pitch);
  const rows = lines.length * 8 - 1;
  const gw = cols * pitch - (pitch - cell);
  const gh = rows * pitch - (pitch - cell);
  const tag = wrap(cfg.tagline ?? '', 50, 2);
  const meta = cfg.location ? String(cfg.location) : '';
  const blockH = 32 + gh + 30 + tag.length * 24 + (meta ? 20 : 0);
  const top = py + Math.max(0, (N * P - 1 - blockH) / 2);
  const gy = top + 32;

  const mask = new Set();
  laid.forEach((l, li) => {
    const off = Math.floor((cols - l.cols) / 2);
    for (const [c, r] of l.cells) mask.add(`${li * 8 + r},${off + c}`);
  });

  const ne = emptyGrid('ne', rx0, gy, cols, rows, pitch, cell, crx, th.lv[0]);
  defs += `${ne.defs}<rect id="nc" width="${cell}" height="${cell}" rx="${crx}"/>`;
  body += ne.body;
  const RN = rng('name-noise');
  let letters = '';
  for (let c = 0; c < cols; c++) {
    const f = c / Math.max(1, cols - 1);
    const tA = 0.3 + f * 1.2;
    const tB = 2.0 + f * 1.6;
    const tC = 10.2 + f * 1.0;
    const byLv = ['', '', '', '', ''];
    for (let r = 0; r < rows; r++) {
      const x = rx0 + c * pitch;
      const y = gy + r * pitch;
      const v = RN();
      const lv = v < 0.35 ? 0 : v < 0.65 ? 1 : v < 0.84 ? 2 : v < 0.95 ? 3 : 4;
      if (lv) byLv[lv] += `<use href="#nc" x="${x}" y="${y}"/>`;
      if (mask.has(`${r},${c}`)) {
        letters += `<rect class="${tl.show('pop', tB + 0.06, tC, { dur: 0.3 })}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="${crx}" fill="${th.lv[4]}"/>`;
        ctx.sq.n++;
      }
    }
    byLv.forEach((u, lv) => {
      if (u) body += `<g class="${tl.show('fade', tA, tB, { dur: 0.2, out: 0.2 })} rmh" fill="${th.lv[lv]}">${u}</g>`;
    });
  }
  body += letters;

  body +=
    `<g class="${tl.show('fade', 0.3, 10.6, { dur: 0.5 })}">` +
    `<text x="${rx0}" y="${top + 12}" class="m" font-size="13" fill="${th.muted}">@${esc(data.login)}</text>` +
    `${legend(th, rx0 + gw, top + 8)}</g>`;
  const ty = gy + gh + 34;
  let tags = tag
    .map((l, i) => `<text x="${rx0}" y="${ty + i * 24}" class="s" font-size="17" fill="${th.fg}"${i === 0 ? ' font-weight="600"' : ''}>${esc(l)}</text>`)
    .join('');
  if (meta) tags += `<text x="${rx0}" y="${ty + tag.length * 24}" class="s" font-size="13.5" fill="${th.muted}">${esc(meta)}</text>`;
  body += `<g class="${tl.show('rise', 3.6, 10.6, { dur: 0.5 })}">${tags}</g>`;

  return {
    alt: `${cfg.name}: portrait and name drawn in contribution squares`,
    svg: svgDoc({ w: W, h: H, title: `${cfg.name}, drawn in contribution squares`, th, tl, body, defs }),
  };
}

/* ───────────────────────── About: a git log ───────────────────────── */

export function about(ctx) {
  const { cfg, th } = ctx;
  const items = (cfg.about ?? []).filter(Boolean).slice(0, 7);
  if (!items.length) return null;
  const tl = new Timeline(12);
  const n = items.length;
  const y0 = 116;
  const gap = 42;
  const H = y0 + (n - 1) * gap + 44;
  let body = cardTitle(th, 'about');
  body += `<text class="m ${tl.show('fade', 0.1, 9.6)}" x="32" y="76" font-size="13.5"><tspan fill="${th.lv[4]}">$</tspan><tspan fill="${th.muted}"> git log --graph --oneline</tspan></text>`;
  if (n > 1) {
    body += `<path class="${tl.draw(0.6, (n - 1) * 0.5, 9.4)}" d="M52 ${y0}V${y0 + (n - 1) * gap}" pathLength="1" stroke-dasharray="1 1" stroke="${th.lv[2]}" stroke-width="2" fill="none"/>`;
  }
  items.forEach((text, i) => {
    const y = y0 + i * gap;
    const t = 0.6 + i * 0.5;
    const out = 9.4 + i * 0.1;
    body += `<rect class="${tl.show('pop', t, out)}" x="45" y="${y - 7}" width="14" height="14" rx="3" fill="${th.lv[4]}" stroke="${th.bg}" stroke-width="3" paint-order="stroke"/>`;
    let x = 76;
    let row = `<text x="${x}" y="${y + 5}" class="m" font-size="14" fill="${th.lv[3]}">${sha7(text)}</text>`;
    x += textW('0000000', 14, true) + 14;
    if (i === 0) {
      const lab = 'HEAD → main';
      const pw = textW(lab, 12, true) + 18;
      row += `<rect x="${x}" y="${y - 10}" width="${pw}" height="20" rx="10" fill="none" stroke="${th.lv[3]}"/>`;
      row += `<text x="${x + pw / 2}" y="${y + 4.5}" text-anchor="middle" class="m" font-size="12" fill="${th.lv[4]}">${lab}</text>`;
      x += pw + 12;
    }
    row += `<text x="${x}" y="${y + 5.5}" class="s" font-size="15" fill="${th.fg}">${esc(truncate(text, Math.floor((808 - x) / (15 * 0.56))))}</text>`;
    body += `<g class="${tl.show('slide', t + 0.1, out, { dx: -12, dur: 0.4 })}">${row}</g>`;
    ctx.sq.n++;
  });
  return { alt: `About: ${items.join(' · ')}`, svg: svgDoc({ w: W, h: H, title: 'About', th, tl, body }) };
}

/* ───────────────────────── Stack: logo blocks ───────────────────────── */

const norm = (s) =>
  String(s).toLowerCase().replace(/\+/g, 'plus').replace(/#/g, 'sharp').replace(/\./g, 'dot').replace(/[^a-z0-9]/g, '');
const ICONS = new Map();
for (const ic of Object.values(simpleIcons)) {
  if (!ic?.slug) continue;
  ICONS.set(ic.slug, ic);
  if (!ICONS.has(norm(ic.title))) ICONS.set(norm(ic.title), ic);
}
const ALIAS = {
  js: 'javascript', ts: 'typescript', node: 'nodedotjs', nodejs: 'nodedotjs', next: 'nextdotjs', nextjs: 'nextdotjs',
  vue: 'vuedotjs', vuejs: 'vuedotjs', nuxt: 'nuxtdotjs', tailwind: 'tailwindcss', postgres: 'postgresql', html: 'html5',
  css3: 'css', golang: 'go', expressjs: 'express', threejs: 'threedotjs', mongo: 'mongodb', k8s: 'kubernetes',
  reactnative: 'react', gcp: 'googlecloud', sass: 'sass', scss: 'sass',
};

export function resolveTool(t) {
  const obj = typeof t === 'object' && t !== null ? t : { name: String(t) };
  const key = norm(obj.icon ?? obj.name);
  const icon = ICONS.get(ALIAS[key] ?? key) ?? null;
  return { name: obj.name ?? icon?.title ?? obj.icon, icon, text: obj.text };
}

const initials = (name) => {
  const w = String(name).split(/[\s.\-_/]+/).filter(Boolean);
  return (w.length > 1 ? w.map((x) => x[0]).join('') : String(name)).slice(0, 3).toUpperCase();
};

export function stack(ctx) {
  const { cfg, th } = ctx;
  const tools = (cfg.stack ?? []).slice(0, 16).map(resolveTool);
  if (!tools.length) return null;
  const tl = new Timeline(11);
  const n = tools.length;
  const rowsN = Math.ceil(n / 8);
  const per = Math.ceil(n / rowsN);
  const S = 76;
  const G = 18;
  const top = 70;
  const rowH = 118;
  const H = top + rowsN * rowH + 4;
  const R = rng('stack');
  const hid = 'opacity:0;transform:scaleX(0)';
  let body = cardTitle(th, 'stack');
  tools.forEach((tool, i) => {
    const row = Math.floor(i / per);
    const inRow = Math.min(per, n - row * per);
    const x = (W - (inRow * S + (inRow - 1) * G)) / 2 + (i % per) * (S + G);
    const y = top + row * rowH;
    const t0 = 0.5 + i * 0.2;
    const out = 8.8 + i * 0.05;
    // The back of each block is a little contribution grid; it flips over to show the logo.
    let back = '';
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) {
        back += `<rect x="${x + 1.5 + b * 19}" y="${y + 1.5 + a * 19}" width="16" height="16" rx="3" fill="${th.lv[1 + Math.floor(R() * 4)]}"/>`;
      }
    }
    body += `<g class="${tl.frames([[0, hid], [t0, hid], [t0 + 0.01, 'opacity:1;transform:scaleX(0)'], [t0 + 0.17, 'opacity:1;transform:scaleX(1)'], [t0 + 0.33, 'opacity:1;transform:scaleX(0)'], [t0 + 0.34, hid], [tl.T, hid]])} rmh">${back}</g>`;
    const color = tool.icon ? readable(`#${tool.icon.hex}`, th.panel, th.fg) : th.lv[4];
    let face = `<rect x="${x + 0.5}" y="${y + 0.5}" width="${S - 1}" height="${S - 1}" rx="12" fill="${th.panel}" stroke="${th.border}"/>`;
    if (tool.icon) {
      face += `<rect x="${x + 0.5}" y="${y + 0.5}" width="${S - 1}" height="${S - 1}" rx="12" fill="${color}" fill-opacity=".08"/>`;
      face += `<g transform="translate(${x + 20} ${y + 20}) scale(1.5)"><path d="${tool.icon.path}" fill="${color}"/></g>`;
    } else {
      face += `<text x="${x + S / 2}" y="${y + S / 2 + 7}" text-anchor="middle" class="m" font-size="20" font-weight="700" fill="${color}">${esc(tool.text ?? initials(tool.name))}</text>`;
    }
    body += `<g class="${tl.frames([[0, hid], [t0 + 0.33, hid], [t0 + 0.34, 'opacity:1;transform:scaleX(0)'], [t0 + 0.52, 'opacity:1;transform:none'], [out, 'opacity:1;transform:none'], [out + 0.35, 'opacity:0;transform:none'], [tl.T, 'opacity:0;transform:none']])}">${face}</g>`;
    body += `<text class="s ${tl.show('fade', t0 + 0.4, out)}" x="${x + S / 2}" y="${y + S + 22}" text-anchor="middle" font-size="12.5" fill="${th.muted}">${esc(truncate(tool.name, 14))}</text>`;
    ctx.sq.n += 17;
  });
  return { alt: `Stack: ${tools.map((t) => t.name).join(', ')}`, svg: svgDoc({ w: W, h: H, title: 'Stack', th, tl, body }) };
}

/* ───────────────────────── Stats: towers of blocks ───────────────────────── */

export function stats(ctx) {
  const { th, data } = ctx;
  const s = data.stats;
  const m = [
    ['Commits', s.commits, 'past year'],
    ['Pull requests', s.prs, 'all time'],
    ['Issues', s.issues, 'all time'],
    ['Stars', s.stars, 'earned'],
    ['Repos', s.repos, 'public'],
  ];
  const tl = new Timeline(11);
  const H = 350;
  const base = 282;
  const P = 14;
  const C = 12;
  const tw = 5 * P - (P - C);
  const maxRows = 12;
  const vmax = Math.max(1, ...m.map((x) => x[1]));
  const colW = (W - 64) / m.length;
  const R = rng('stats');
  let body = cardTitle(th, 'stats') + (data.sample ? samplePill(th, 808, 32) : '');
  body += `<line x1="32" x2="808" y1="${base + 8}" y2="${base + 8}" stroke="${th.border}"/>`;
  m.forEach(([label, v, sub], j) => {
    const cx = 32 + colW * (j + 0.5);
    const x0 = cx - tw / 2;
    // Square-root scale, so a small number still gets a visible tower next to a big one.
    const rows = v > 0 ? Math.max(1, Math.round(maxRows * Math.sqrt(v / vmax))) : 0;
    const out = 8.6 + j * 0.1;
    let last = 0.5 + j * 0.22;
    for (let k = 0; k < rows; k++) {
      const t = 0.5 + j * 0.22 + k * 0.1;
      last = t;
      const y = base - (k + 1) * P + (P - C);
      let cells = '';
      for (let b = 0; b < 5; b++) {
        let lv = k === rows - 1 ? 4 : k / rows < 0.45 ? 2 : 3;
        if (k !== rows - 1 && R() < 0.3) lv = clamp(lv + (R() < 0.5 ? -1 : 1), 1, 4);
        cells += `<rect x="${x0 + b * P}" y="${y}" width="${C}" height="${C}" rx="2" fill="${th.lv[lv]}"/>`;
      }
      body += `<g class="${tl.show('drop', t, out + (rows - k) * 0.02, { dy: 60, dur: 0.45 })}">${cells}</g>`;
      ctx.sq.n += 5;
    }
    const topY = base - rows * P + (P - C);
    body += `<text class="s ${tl.show('pop', last + 0.35, out)}" x="${cx}" y="${topY - 12}" text-anchor="middle" font-size="22" font-weight="700" fill="${th.fg}">${fmtNum(v)}</text>`;
    body += `<text class="s" x="${cx}" y="${base + 34}" text-anchor="middle" font-size="13.5" font-weight="600" fill="${th.fg}">${label}</text>`;
    body += `<text class="m" x="${cx}" y="${base + 52}" text-anchor="middle" font-size="11" fill="${th.muted}">${sub}</text>`;
  });
  return {
    alt: m.map(([l, v, sub]) => `${l} (${sub}): ${v}`).join(', '),
    svg: svgDoc({ w: W, h: H, title: 'GitHub stats', th, tl, body }),
  };
}

/* ───────────────────────── Languages: 100 squares ───────────────────────── */

export function languages(ctx) {
  const { th, data } = ctx;
  const all = data.languages.filter((l) => l.size > 0);
  const tl = new Timeline(11);
  const H = 340;
  let body = cardTitle(th, 'languages') + (data.sample ? samplePill(th, 808, 32) : '');
  if (!all.length) {
    body += `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" class="s" font-size="15" fill="${th.muted}">No public code yet</text>`;
    return { alt: 'Languages: none yet', svg: svgDoc({ w: W, h: H, title: 'Languages', th, tl, body }) };
  }
  const total = all.reduce((a, l) => a + l.size, 0);
  const list = all.slice(0, 7).map((l) => ({ name: l.name, color: readable(hex(l.color) ?? th.faint, th.bg, th.fg, 1.6) }));
  const sizes = all.slice(0, 7).map((l) => l.size);
  const rest = all.slice(7).reduce((a, l) => a + l.size, 0);
  if (rest > 0) {
    list.push({ name: 'Other', color: th.faint });
    sizes.push(rest);
  }
  // Largest remainder, so the squares always add up to exactly 100.
  const exact = sizes.map((s) => (s / total) * 100);
  const sq = exact.map(Math.floor);
  let left = 100 - sq.reduce((a, b) => a + b, 0);
  exact
    .map((e, i) => [e - Math.floor(e), i])
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => {
      if (left > 0) {
        sq[i]++;
        left--;
      }
    });
  const order = [];
  list.forEach((_, i) => {
    for (let k = 0; k < sq[i]; k++) order.push(i);
  });
  const x0 = 40;
  const y0 = 76;
  const P = 22;
  const C = 19;
  const firstT = new Array(list.length).fill(null);
  order.forEach((li, i) => {
    const t = 0.5 + i * 0.03;
    if (firstT[li] === null) firstT[li] = t;
    body += `<rect class="${tl.show('pop', t, 8.8 + i * 0.006, { dur: 0.25 })}" x="${x0 + (i % 10) * P}" y="${y0 + Math.floor(i / 10) * P}" width="${C}" height="${C}" rx="3" fill="${list[li].color}"/>`;
    ctx.sq.n++;
  });
  const lx = 300;
  const maxPct = Math.max(...exact);
  list.forEach((l, i) => {
    const y = 92 + i * 26;
    const pct = exact[i];
    let row = `<rect x="${lx}" y="${y - 10}" width="12" height="12" rx="2" fill="${l.color}"/>`;
    row += `<text x="${lx + 22}" y="${y}" class="s" font-size="14" fill="${th.fg}">${esc(truncate(l.name, 18))}</text>`;
    const tiny = Math.max(1, Math.round((pct / maxPct) * 30));
    for (let k = 0; k < tiny; k++) row += `<rect x="${470 + k * 8}" y="${y - 9}" width="6" height="6" rx="1" fill="${l.color}"/>`;
    row += `<text x="808" y="${y}" text-anchor="end" class="m" font-size="13" fill="${th.muted}">${esc(pct < 1 ? '<1' : pct.toFixed(1))}%</text>`;
    body += `<g class="${tl.show('slide', firstT[i] ?? 3.5, 8.8, { dx: -8 })}">${row}</g>`;
  });
  body += `<text x="${x0}" y="322" class="s" font-size="12" fill="${th.muted}">Each square is 1% of the code in my public repos</text>`;
  return {
    alt: `Languages: ${list.map((l, i) => `${l.name} ${exact[i].toFixed(1)}%`).join(', ')}`,
    svg: svgDoc({ w: W, h: H, title: 'Languages', th, tl, body }),
  };
}

/* ───────────────────────── Streak: the year, with the longest run lit ───────────────────────── */

export function streak(ctx) {
  const { th, data } = ctx;
  const tl = new Timeline(14);
  const H = 262;
  const x0 = 60;
  const y0 = 114;
  const P = 14;
  const C = 11;
  let defs = `<rect id="sc" width="${C}" height="${C}" rx="2"/>`;
  let body = cardTitle(th, 'streak') + (data.sample ? samplePill(th, 808, 32) : '');

  const days = data.calendar;
  const first = new Date(`${days[0].date}T00:00:00Z`).getUTCDay();
  let cells = days.map((d, i) => ({ ...d, c: Math.floor((first + i) / 7), r: (first + i) % 7 }));
  const shift = Math.max(0, cells.at(-1).c + 1 - 53);
  cells = cells.filter((d) => d.c >= shift).map((d) => ({ ...d, c: d.c - shift }));
  const ncols = cells.at(-1).c + 1;
  const byCol = Array.from({ length: ncols }, () => []);
  for (const d of cells) byCol[d.c].push(d);
  const pos = (d) => [x0 + d.c * P, y0 + d.r * P];

  // Month and weekday labels, as on GitHub.
  const labels = [];
  let lastM = -1;
  byCol.forEach((col, c) => {
    const m = new Date(`${col[0].date}T00:00:00Z`).getUTCMonth();
    if (m !== lastM) labels.push({ c, m });
    lastM = m;
  });
  if (labels.length > 1 && labels[1].c - labels[0].c < 3) labels.shift();
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  for (const { c, m } of labels) body += `<text x="${x0 + c * P}" y="${y0 - 9}" class="s" font-size="11" fill="${th.muted}">${MONTHS[m]}</text>`;
  for (const [r, l] of [[1, 'Mon'], [3, 'Wed'], [5, 'Fri']]) {
    body += `<text x="${x0 - 8}" y="${y0 + r * P + 9.5}" text-anchor="end" class="s" font-size="11" fill="${th.muted}">${l}</text>`;
  }

  body += `<g fill="${th.lv[0]}">${cells.map((d) => `<use href="#sc" x="${pos(d)[0]}" y="${pos(d)[1]}"/>`).join('')}</g>`;
  let year = '';
  byCol.forEach((col, c) => {
    const by = ['', '', '', '', ''];
    for (const d of col) {
      if (!d.level) continue;
      by[d.level] += `<use href="#sc" x="${pos(d)[0]}" y="${pos(d)[1]}"/>`;
      ctx.sq.n++;
    }
    by.forEach((u, lv) => {
      if (u) year += `<g class="${tl.show('fade', 0.3 + c * 0.025, 11.4 + c * 0.006, { dur: 0.25 })}" fill="${th.lv[lv]}">${u}</g>`;
    });
  });

  const L = data.streak.longest;
  const run = L.len ? cells.filter((d) => d.date >= L.start && d.date <= L.end) : [];
  if (run.length) {
    // Dim the year, then light the longest streak one day at a time.
    body += `<g class="${tl.frames([[0, 'opacity:1'], [2.0, 'opacity:1'], [2.5, 'opacity:.35'], [tl.T, 'opacity:.35']])}">${year}</g>`;
    const step = Math.min(0.14, 3.4 / run.length);
    let lit = '';
    run.forEach((d, k) => {
      lit += `<rect class="${tl.show('pop', 2.4 + k * step, 11.2, { dur: 0.22, out: 0.4 })}" x="${pos(d)[0]}" y="${pos(d)[1]}" width="${C}" height="${C}" rx="2" fill="${th.lv[4]}"/>`;
    });
    if (th.mode === 'dark') {
      defs += '<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>';
      body += `<g filter="url(#glow)">${lit}</g>`;
    } else body += lit;
    const tEnd = 2.4 + run.length * step + 0.2;
    body += `<text class="s ${tl.show('rise', tEnd, 11.2)}" x="${x0}" y="242" font-size="14" fill="${th.muted}">Longest streak <tspan fill="${th.lv[4]}" font-weight="700">${L.len} ${L.len === 1 ? 'day' : 'days'}</tspan>  ·  ${fmtDate(L.start)} – ${fmtDate(L.end, true)}</text>`;
  } else {
    body += year;
    body += `<text class="s ${tl.show('fade', 1.6, 11.2)}" x="${x0}" y="242" font-size="14" fill="${th.muted}">No streak yet. Tomorrow is a good day to start one.</text>`;
  }

  const cur = data.streak.current;
  body += `<g class="${tl.show('fade', 0.3, 11.4)}">`;
  body += `<text x="32" y="78" class="s" font-size="15" fill="${th.fg}"><tspan font-weight="700">${fmtNum(data.total)}</tspan> contributions in the last year</text>`;
  body += `<text x="808" y="78" text-anchor="end" class="s" font-size="13" fill="${th.muted}">Current streak <tspan fill="${th.fg}" font-weight="600">${cur} ${cur === 1 ? 'day' : 'days'}</tspan></text>`;
  body += `${legend(th, 808, 238)}</g>`;

  return {
    alt: `${data.total} contributions in the last year. Longest streak: ${L.len} days. Current streak: ${cur} days.`,
    svg: svgDoc({ w: W, h: H, title: 'Contribution streak', th, tl, body, defs }),
  };
}

/* ───────────────────────── Projects: one card per repo ───────────────────────── */

export function projectCards(ctx) {
  const { th, data } = ctx;
  return data.projects
    .filter((p) => p.name)
    .map((p, idx) => {
      const tl = new Timeline(10);
      const w = 410;
      const h = 164;
      const full = `${p.owner}/${p.name}`;
      const R = rng(`project:${full}`);
      const bits = hashStr(full);
      // A mirrored 5×5 identicon for the repo, built from squares.
      const on = [];
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 3; c++) {
          if ((bits >> (r * 3 + c)) & 1 || (c === 2 && r === 2)) {
            on.push([r, c]);
            if (c < 2) on.push([r, 4 - c]);
          }
        }
      }
      on.sort(() => R() - 0.5);
      let body = '';
      body += emptyGrid('pi', 24, 24, 5, 5, 9, 8, 1.5, th.lv[0]).body;
      const defs = emptyGrid('pi', 24, 24, 5, 5, 9, 8, 1.5, th.lv[0]).defs;
      on.forEach(([r, c], k) => {
        body += `<rect class="${tl.show('pop', 0.3 + k * 0.05, 8.2 + k * 0.01, { dur: 0.25 })}" x="${24 + c * 9}" y="${24 + r * 9}" width="8" height="8" rx="1.5" fill="${th.lv[2 + Math.floor(R() * 3)]}"/>`;
        ctx.sq.n++;
      });
      body += `<g class="${tl.show('slide', 0.6, 8.2, { dx: -8 })}">`;
      body += `<text x="84" y="44" class="s" font-size="17" font-weight="700" fill="${th.fg}">${esc(truncate(p.name, 28))}</text>`;
      body += `<text x="84" y="64" class="m" font-size="12" fill="${th.muted}">${esc(truncate(full, 38))}</text></g>`;
      body += `<text x="386" y="42" text-anchor="end" class="s" font-size="16" fill="${th.muted}">↗</text>`;
      const desc = wrap(p.description || 'No description yet', 50, 2);
      body += `<g class="${tl.show('fade', 0.9, 8.2)}">${desc.map((l, i) => `<text x="24" y="${100 + i * 20}" class="s" font-size="13.5" fill="${p.description ? th.muted : th.faint}">${esc(l)}</text>`).join('')}</g>`;
      let meta = '';
      let x = 24;
      if (p.language) {
        const lc = readable(hex(p.languageColor) ?? th.faint, th.bg, th.fg, 1.6);
        meta += `<rect x="${x}" y="${137}" width="10" height="10" rx="2" fill="${lc}"/><text x="${x + 16}" y="146" class="s" font-size="12.5" fill="${th.muted}">${esc(p.language)}</text>`;
        x += 16 + textW(p.language, 12.5) + 18;
      }
      meta += `<text x="${x}" y="146" class="s" font-size="12.5" fill="${th.muted}">★ ${fmtNum(p.stars)}</text>`;
      x += textW(`★ ${fmtNum(p.stars)}`, 12.5) + 18;
      meta += `<text x="${x}" y="146" class="s" font-size="12.5" fill="${th.muted}">${fmtNum(p.forks)} ${p.forks === 1 ? 'fork' : 'forks'}</text>`;
      body += `<g class="${tl.show('fade', 1.1, 8.2)}">${meta}</g>`;
      if (data.sample) body += samplePill(th, 386, 142);
      return {
        slug: `project-${idx + 1}`,
        url: `https://github.com/${full}`,
        alt: `${p.name}${p.description ? `: ${p.description}` : ''}`,
        svg: svgDoc({ w, h, title: `Project: ${p.name}`, th, tl, body, defs }),
      };
    });
}

/* ───────────────────────── Links: pixel-icon buttons ───────────────────────── */

const PIX = {
  github: [
    '.....#####.....', '...#########...', '..##.#####.##..', '.###..###..###.', '.###.......###.',
    '###.........###', '###.........###', '###.........###', '###.........###', '####.......####',
    '.##.##...#####.', '.##......#####.', '..####...####..', '...###...###...', '.....#...#.....',
  ],
  instagram: [
    '.###########.', '#...........#', '#........##.#', '#........##.#', '#....###....#', '#...#...#...#', '#...#...#...#',
    '#...#...#...#', '#....###....#', '#...........#', '#...........#', '#...........#', '.###########.',
  ],
  linkedin: [
    '.###########.', '#############', '##..#########', '##..#########', '#############', '##..#.....###', '##..#..##..##',
    '##..#..##..##', '##..#..##..##', '##..#..##..##', '##..#..##..##', '#############', '.###########.',
  ],
  email: [
    '.............', '.............', '#############', '##.........##', '#.#.......#.#', '#..#.....#..#', '#...#...#...#',
    '#....#.#....#', '#.....#.....#', '#...........#', '#############', '.............', '.............',
  ],
};

const LINKS = [
  ['instagram', 'Instagram', (h) => `https://instagram.com/${h}`, (h) => `@${h}`],
  ['github', 'GitHub', (h) => `https://github.com/${h}`, (h) => `@${h}`],
  ['linkedin', 'LinkedIn', (h) => `https://www.linkedin.com/in/${h}`, (h) => `in/${h}`],
  ['email', 'Email', (h) => `mailto:${h}`, (h) => h],
];

export function linkCards(ctx) {
  const { cfg, th, data } = ctx;
  const given = { github: data.login, ...(cfg.links ?? {}) };
  return LINKS.filter(([key]) => given[key]).map(([key, label, toUrl, toShow]) => {
    let handle = String(given[key]).trim().replace(/^mailto:/, '');
    let url;
    if (/^https?:\/\//.test(handle)) {
      url = handle;
      handle = handle.replace(/\/+$/, '').split('/').pop();
    } else {
      handle = handle.replace(/^@/, '');
      url = toUrl(handle);
    }
    const tl = new Timeline(9);
    const w = 200;
    const h = 60;
    let body = '';
    // Every icon fills the same 39px box, whatever its pixel resolution.
    const ip = 39 / PIX[key].length;
    const ic = +(ip * 0.86).toFixed(2);
    PIX[key].forEach((row, r) => {
      let cells = '';
      [...row].forEach((px, c) => {
        if (px !== '#') return;
        cells += `<rect x="${+(16 + c * ip).toFixed(2)}" y="${+(11 + r * ip).toFixed(2)}" width="${ic}" height="${ic}"/>`;
        ctx.sq.n++;
      });
      if (cells) body += `<g class="${tl.show('fade', 0.3 + r * 0.06, 7.6 + r * 0.02, { dur: 0.2 })}" fill="${th.lv[4]}">${cells}</g>`;
    });
    body += `<g class="${tl.show('slide', 0.9, 7.6, { dx: -8 })}">`;
    body += `<text x="66" y="27" class="s" font-size="14" font-weight="600" fill="${th.fg}">${label}</text>`;
    body += `<text x="66" y="44" class="m" font-size="11" fill="${th.muted}">${esc(truncate(toShow(handle), 19))}</text></g>`;
    return { slug: `link-${key}`, url, alt: `${label}: ${toShow(handle)}`, svg: svgDoc({ w, h, title: label, th, tl, body }) };
  });
}

/* ───────────────────────── Footer: git push ───────────────────────── */

export function footer(ctx, fileCount) {
  const { th, data } = ctx;
  const tl = new Timeline(12);
  const H = 224;
  const out = 9.8;
  let body = '';
  [2, 3, 4].forEach((lv, i) => {
    body += `<rect x="${24 + i * 16}" y="20" width="10" height="10" rx="2" fill="${th.lv[lv]}"/>`;
  });
  body += `<text class="m ${tl.show('fade', 0.2, out)}" x="32" y="64" font-size="15" fill="${th.lv[4]}">$</text>`;
  const cmd = 'git push origin main';
  [...cmd].forEach((ch, i) => {
    if (ch !== ' ') body += `<text class="m ${tl.show('fade', 0.5 + i * 0.055, out, { dur: 0.04 })}" x="${50 + i * 9}" y="64" font-size="15" fill="${th.fg}">${esc(ch)}</text>`;
  });
  const tT = 0.5 + cmd.length * 0.055 + 0.3;
  body += `<text class="m ${tl.show('fade', tT, out)}" x="32" y="94" font-size="13.5" fill="${th.muted}">Enumerating objects: ${fileCount}, done.</text>`;
  body += `<text class="m ${tl.show('fade', tT + 0.2, out)}" x="32" y="120" font-size="13.5" fill="${th.muted}">Writing objects:</text>`;
  const bx = 176;
  const nb = 32;
  const track = emptyGrid('pb', bx, 110, nb, 1, 13, 10, 2, th.lv[0]);
  body += track.body;
  for (let i = 0; i < nb; i++) {
    body += `<rect class="${tl.show('pop', tT + 0.3 + i * 0.05, out + i * 0.004, { dur: 0.2 })}" x="${bx + i * 13}" y="110" width="10" height="10" rx="2" fill="${th.lv[1 + Math.floor((i / nb) * 4)]}"/>`;
    ctx.sq.n++;
  }
  const tB = tT + 0.3 + nb * 0.05 + 0.1;
  body += `<text class="m ${tl.show('fade', tB, out)}" x="${bx + nb * 13 + 8}" y="120" font-size="13.5" fill="${th.muted}">100% (${fileCount}/${fileCount}), done.</text>`;
  body += `<text class="m ${tl.show('fade', tB + 0.25, out)}" x="32" y="146" font-size="13.5" fill="${th.muted}">To github.com/${esc(data.login)}/${esc(data.login)}.git</text>`;
  body += `<text class="m ${tl.show('rise', tB + 0.55, out)}" x="32" y="174" font-size="15" font-weight="700" fill="${th.lv[4]}">Everything up-to-date</text>`;
  body += `<g class="${tl.show('fade', tB + 0.9, out)}"><text class="m" x="32" y="202" font-size="15" fill="${th.lv[4]}">$</text><rect class="blink" x="50" y="190" width="9" height="15" fill="${th.fg}"/></g>`;
  body += `<text class="m ${tl.show('fade', tB + 0.9, out)}" x="808" y="202" text-anchor="end" font-size="11.5" fill="${th.muted}">${fmtNum(ctx.sq.n)} squares · updated ${fmtDate(ctx.today, true)}</text>`;
  return {
    alt: 'git push origin main: Everything up-to-date',
    svg: svgDoc({
      w: W, h: H, title: 'git push origin main', th, tl, body, defs: track.defs,
      css: '.blink{animation:blink 1.1s steps(1) infinite}@keyframes blink{50%{opacity:0}}@media (prefers-reduced-motion:reduce){.blink{animation:none}}',
    }),
  };
}
