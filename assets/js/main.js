// The page: one canvas of characters, some paragraphs floating over it, and
// the plumbing between them.

import { Field } from './ascii.js';
import { Eye, TONE } from './eye.js';
import { Clouds, makePuffs } from './clouds.js';
import { keypair, derive, mulberry32, TINTS, STYLES, PUPILS, MUTE } from './seed.js';
import { LINES } from './lines.js';
import { encapsulate, decapsulate } from './mlkem.js';
import { hex, unhex } from './keccak.js';
import { BASELINE } from './glyphs.js';
import { sunElevation, torontoTime, skyAt } from './sky.js';
import { makeCloud, forecast, describe as describeSky, paint as paintSky } from './weather.js';

const root = document.documentElement;
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const query = new URLSearchParams(location.search);

const canvas = $('#field');
const ctx = canvas.getContext('2d');
const atlas = document.createElement('canvas');
const hasEye = document.body.dataset.eye !== 'none';
const motion = matchMedia('(prefers-reduced-motion: reduce)');

const eye = new Eye();
const clouds = new Clouds();   // the ones with words in them, and the eye's thoughts
let field = null, prev = null;
let W = 0, H = 0, cw = 6, cwDev = 6, lineH = 24, wide = false, coarser = 0;
let still = motion.matches;
let clock = 0;          // seconds of ambient time; stops while holding still
let night = 0, sunNow = 0;
const sunText = () => `${Math.abs(sunNow).toFixed(1)}° ${sunNow > 0 ? 'above' : 'below'} the horizon`;

// ---------------------------------------------------------------- the eye

let seed = '';          // 16 random bytes, in hex; also the URL fragment
let key = null;         // what was grown from it: the key pair, and proof that it works
let rnd = Math.random;

function readSeed() {
  const h = location.hash.slice(1).toLowerCase();
  return /^([0-9a-f]{2}){1,32}$/.test(h) ? h : null;
}
const freshSeed = () => hex(crypto.getRandomValues(new Uint8Array(16)));

// Generate a key pair from the seed, check that it really is one by sending
// a secret through it, and read the eye out of the public half. The secret
// half is used for that one check and then forgotten.
function forge(seedHex) {
  const { publicKey, secretKey } = keypair(unhex(seedHex));
  const sent = encapsulate(publicKey, crypto.getRandomValues(new Uint8Array(32)));
  const received = decapsulate(secretKey, sent.ciphertext);
  return {
    publicKey,
    works: received.every((b, i) => b === sent.sharedSecret[i]),
    secret: hex(received.subarray(0, 6)),
    params: derive(publicKey),
  };
}

function wear(next) {
  key = next;
  eye.p = next.params;
  mute = eye.p.voice < MUTE;
  mind.worn = performance.now(); mind.blinks = 0;
  rnd = mulberry32(eye.p.idleSeed);
  root.style.setProperty('--tint', TINTS[eye.p.tint].css);
  brew();
  buildAtlas();
  describe(true);
}

function setSeed(next, { animate = false, push = false } = {}) {
  seed = next;
  const forged = forge(seed);
  if (push) history.pushState(null, '', '#' + seed);
  else if (location.hash.slice(1) !== seed) history.replaceState(null, '', '#' + seed);
  hush();
  if (animate && eye.p && !still) {
    // Close, become someone else, open.
    lids.then = () => {
      wear(forged);
      dilation = 1.5;
      mind.greeting = 'born'; mind.next = performance.now() + 900; mind.pokes = 0;
    };
    lids.until = performance.now() + 260;
  } else wear(forged);
}

// What the page says about the key and the eye it is showing.
let said = '';
function describe(force = false) {
  const p = eye.p, info = eye.info;
  if (!p || !key || !info.u) return;
  const state = p.hex + info.u + info.v + drifters.filter((d) => d.scale).length;
  if (state === said && !force) return;
  said = state;
  const vec = (v) => `(${v[0]}, ${v[1]})`;
  const outer = TINTS[p.tint].name, inner = TINTS[p.inner].name;
  const flat = Math.round((1 - p.squash) * 100);
  const text = {
    name: p.name,
    short: seed.length > 12 ? seed.slice(0, 6) + '…' + seed.slice(-4) : seed,
    key: hex(key.publicKey.subarray(0, 8)).match(/.{4}/g).join(' ') + ' …',
    print: p.hex.slice(0, 16).match(/.{4}/g).join(' '),
    tints: outer === inner ? `${outer} throughout` : `${outer}, with ${inner} around the pupil`,
    pupil: PUPILS[p.pupil.kind],
    style: STYLES[p.style],
    shape: flat < 2 ? 'almost perfectly round' : `flattened by ${flat}%`,
    bad: `${vec(p.lattice.basis[0].map(Math.round))} and ${vec(p.lattice.basis[1].map(Math.round))}`,
    good: `${vec(info.u)} and ${vec(info.v)}`,
    steps: String(info.steps),
    spirals: `${Math.max(...info.spirals)} arms one way and ${Math.min(...info.spirals)} the other`,
    secret: key.works ? `the same 32 bytes, beginning ${key.secret.match(/.{4}/g).join(' ')}` : 'different bytes, which means this page has a bug',
    blinks: String(Math.round(blinkGap())),
    sky: describeSky(drifters.filter((d) => d.scale).map((d) => d.kind)),
    voice: mute ? 'never speaks, as one eye in seven does not' : `thinks aloud about every ${Math.round(museGap() / 1000)} seconds`,
  };
  for (const el of $$('[data-eye]')) if (text[el.dataset.eye] !== undefined) el.textContent = text[el.dataset.eye];
}

// ------------------------------------------------------------- the canvas

const TONE_STYLE = () => [
  null,
  'rgb(236 240 255 / 0.74)',              // the white of the eye
  TINTS[eye.p ? eye.p.tint : 0].css,      // the iris
  '#ffffff',                              // highlights
  'rgb(255 255 255 / 0.97)',              // clouds
  'rgb(226 232 255 / 0.55)',              // stars
  TINTS[eye.p ? eye.p.inner : 0].css,     // the ring of iris around the pupil
  'rgb(226 232 255 / 0.6)',               // eyelids
  'rgb(255 255 255 / 0.46)',              // far clouds
];

function buildAtlas() {
  if (!field) return;
  const chDev = cwDev * 2, size = cwDev / 0.6;
  const tones = TONE_STYLE();
  atlas.width = 95 * cwDev;
  atlas.height = tones.length * chDev;
  const a = atlas.getContext('2d');
  a.font = `${size}px "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`;
  a.textAlign = 'center';
  a.textBaseline = 'alphabetic';
  for (let t = 1; t < tones.length; t++) {
    a.fillStyle = tones[t];
    for (let g = 1; g < 95; g++) {
      a.save();
      a.beginPath(); a.rect(g * cwDev, t * chDev, cwDev, chDev); a.clip();
      a.fillText(String.fromCharCode(32 + g), g * cwDev + cwDev / 2, t * chDev + BASELINE * size);
      a.restore();
    }
  }
  prev.fill(0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function paint() {
  const { cols, glyph, tone } = field;
  const chDev = cwDev * 2;
  for (let cell = 0; cell < glyph.length; cell++) {
    const key = glyph[cell] ? glyph[cell] | (tone[cell] << 7) : 0;
    if (key === prev[cell]) continue;
    prev[cell] = key;
    const x = (cell % cols) * cwDev, y = ((cell / cols) | 0) * chDev;
    ctx.clearRect(x, y, cwDev, chDev);
    if (key) ctx.drawImage(atlas, glyph[cell] * cwDev, tone[cell] * chDev, cwDev, chDev, x, y, cwDev, chDev);
  }
}

// Stars: fixed cells that are lit only when the sky is dark and empty there.
let stars = [];
function seedStars() {
  const r = mulberry32(0x5eed);
  stars = [];
  const n = Math.round(field.cols * field.rows / 170);
  for (let i = 0; i < n; i++) {
    stars.push({ cell: (r() * field.rows | 0) * field.cols + (r() * field.cols | 0), glyph: '..\'.`+*.'.charCodeAt(r() * 8 | 0) - 32, rank: r(), phase: r() * 6.283, rate: 0.3 + r() * 1.2 });
  }
}
function drawStars() {
  if (night <= 0.02) return;
  const { glyph, tone } = field;
  for (const s of stars) {
    if (s.rank > night || glyph[s.cell] || tone[s.cell]) continue;
    if (Math.sin(clock * s.rate + s.phase) < -0.72) continue; // a twinkle
    glyph[s.cell] = s.glyph; tone[s.cell] = TONE.FAINT;
  }
}

// ----------------------------------------------------------------- layout

const items = $$('.cloud').map((el, i) => {
  const [fx, fy] = (el.dataset.home || '0.5 0.5').split(' ').map(Number);
  const body = { x: 0, y: 0, w: 0, h: 0, puffs: makePuffs(0x9e37 + i * 7919) };
  return { el, btn: $('h2 button', el), body, fx, fy, x: 0, y: 0, w: 0, h: 0, open: el.hasAttribute('data-open'), placed: false, stamp: 0, drag: null, hover: false, tx: 0, ty: 0 };
});
// Clouds with nothing to say, for company. Which kinds are out depends on
// the date in Toronto (or on ?sky=N); see weather.js for what they are.
const today = () => {
  const forced = query.get('sky');
  if (forced !== null && forced !== '' && isFinite(+forced)) return +forced;
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};
let drifters = [];

// Make today's clouds. With a new key only the altocumulus changes, because
// it is laid out on the lattice of the iris.
function brew() {
  if (!hasEye || !eye.p) return;
  const [[x1, y1], [x2, y2]] = eye.p.lattice.basis, k = 1 / eye.p.stretch;
  const lattice = { u: [x1, y1 * k], v: [x2, y2 * k] };
  const day = today(), seen = {};
  if (drifters.length && drifters.day === day) {
    for (const d of drifters) if (d.kind === 'altocumulus') Object.assign(d, makeCloud(d.kind, d.seed, lattice));
    return;
  }
  drifters = forecast(day).map((kind, i) => {
    const r = mulberry32(0xc10d + day * 131 + i * 977), nth = seen[kind] = (seen[kind] || 0) + 1, seed = (day * 7919 + i * 104729) >>> 0;
    const cloud = makeCloud(kind, seed, lattice);
    const lane = cloud.lanes[0] + (cloud.lanes[1] - cloud.lanes[0]) * ((0.13 + r() * 0.2 + nth * 0.618034) % 1);
    return { ...cloud, seed, lane, offset: (i * 0.381966 + 0.2 * r()) % 1, bob: r() * 6.283, at: 0, span: 0, x: 0, y: 0, angle: 0, scale: 0, fade: 1, body: { x: 0, y: 0, w: 0, h: 0 } };
  });
  drifters.day = day;
}

// The wind goes round the eye. Each drifting cloud follows a streamline of
// ideal flow past a cylinder, psi = y (1 - a^2 / r^2), moves along it at
// the speed the flow has there (slow in front of the eye and behind it,
// twice as fast over the top) and leans the way the flow is heading. The
// cylinder is a little larger than the eye and sits a little lower, so
// that it shelters the label too.
function drift(dt) {
  const room = lanes.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);
  const count = wide ? clamp(Math.round(W * room / 105000), 5, 12) : clamp(Math.round(room / 230), 3, 12);
  const size = wide ? clamp(W / 1440, 0.85, 1.25) : 0.62;
  const margin = 44, sink = wide ? Math.max(0, (region.caption.y1 + 12 - (eye.cy + eye.R + margin)) / 2) : 0;
  const ox = eye.cx, oy = eye.cy + sink;
  drifters.forEach((d, i) => {
    const b = d.body;
    if (i >= count || room < 40) { d.scale = b.w = b.h = 0; return; }
    d.scale = size;
    b.w = 2 * d.hw * size; b.h = 2 * d.hh * size;
    const span = W + b.w + 240;
    d.speed = (3 + 15 * d.depth) * (wide ? 1 : 0.6);
    if (d.span !== span) { d.span = span; d.at = ((d.offset * span + (+query.get('t') || 0) * d.speed) % span) - b.w / 2 - 120; }
    let lane = d.lane * room;
    for (const [a, z] of lanes) { if (z <= a) continue; if (lane <= z - a) { lane += a; break; } lane -= z - a; }

    const a = wide ? eye.R + margin + sink + Math.min(b.h / 2, 46) : 0;
    const X = d.at - ox, far = lane - oy;
    let Y = far, speed = 1, lean = 0;
    if (a > 0) {
      // Solve y (1 - a^2 / (X^2 + y^2)) = |far| for y. The left side grows
      // with y outside the cylinder, so halving the interval finds it.
      const want = Math.abs(far);
      let lo = want, hi = want + a;
      for (let n = 0; n < 14; n++) {
        const mid = (lo + hi) / 2;
        if (mid - a * a * mid / (X * X + mid * mid) < want) lo = mid; else hi = mid;
      }
      Y = far > 0 ? hi : -hi;
      const r2 = X * X + Y * Y, vx = 1 - a * a * (X * X - Y * Y) / (r2 * r2), vy = -2 * a * a * X * Y / (r2 * r2);
      speed = clamp(Math.hypot(vx, vy), 0.3, 2);
      lean = Math.atan2(vy, vx) * d.tilt;
    }
    if (!still) {
      d.at += d.speed * speed * Math.cos(lean / (d.tilt || 1)) * dt;
      if (d.at > W + b.w / 2 + 120) d.at -= span;
    }
    d.x = d.at; d.y = oy + Y + 6 * Math.sin(clock * 0.13 + d.bob); d.angle = lean;
    b.x = d.x - b.w / 2; b.y = d.y - b.h / 2;
    // A cloud that would touch the eye thins to nothing instead, and forms again on the far side.
    const gap = Math.hypot(clamp(eye.cx, b.x, b.x + b.w) - eye.cx, clamp(eye.cy, b.y, b.y + b.h) - eye.cy) - eye.R;
    d.fade = wide ? clamp((gap - 6) / 46, 0, 1) : 1;
  });
}

// What the eye is thinking: a cloud of its own, and the puffs leading up to it.
const thought = {
  el: $('#thought'), on: false, until: 0, last: -1e9, box: { x: 0, y: 0, w: 0, h: 0 },
  body: { x: 0, y: 0, w: 0, h: 0, puffs: makePuffs(0x7a1c) },
  trail: [0, 1, 2].map(() => ({ cx: 0, cy: 0, r: 0, want: 0 })),
};
clouds.bodies = [...items.map((c) => c.body), thought.body, ...thought.trail];

let lanes = [[0, 0]];
let region = { x0: 0, y0: 0, x1: 0, y1: 0, caption: { x0: 0, y0: 0, x1: 0, y1: 0 }, speech: { x0: 0, y0: 0, x1: 0, y1: 0 } };


// An open cloud is as narrow as it can be while still fitting in the sky. If
// no width is enough, its text scrolls inside it.
function fit(c) {
  const more = $('.more', c.el), style = c.el.style;
  style.width = style.maxWidth = '';
  if (more) more.style.maxHeight = '';
  c.el.classList.remove('tight');
  if (!wide || !c.open || !more) return;
  const ch = parseFloat(getComputedStyle(c.el).fontSize) * 0.6;
  const roomH = (w, h) => { const k = halo({ w, h }); return region.y1 - region.y0 - k.t - k.b; };
  const roomW = region.x1 - region.x0 - 2 * halo({ w: 400, h: 400 }).x - 12;
  let width = c.el.offsetWidth / ch;
  for (;;) {
    const h = c.el.offsetHeight;
    if (h <= roomH(width * ch, h)) return;
    const next = Math.min(width + 6, Math.floor(roomW / ch));
    if (next <= width) break;
    width = next;
    style.width = style.maxWidth = `${width}ch`;
  }
  const h = c.el.offsetHeight;
  c.el.classList.add('tight');
  more.style.maxHeight = `${Math.max(120, more.offsetHeight - (h - roomH(width * ch, h)) - 40)}px`;
}

function measure() {
  if (wide) {
    for (const c of items) { c.w = c.el.offsetWidth; c.h = c.el.offsetHeight; }
  } else {
    const sx = window.scrollX, sy = window.scrollY;
    for (const c of items) {
      const cs = getComputedStyle(c.el), r = c.el.getBoundingClientRect();
      const pl = parseFloat(cs.paddingLeft), pt = parseFloat(cs.paddingTop);
      c.x = r.left + sx + pl; c.y = r.top + sy + pt;
      c.w = r.width - pl - parseFloat(cs.paddingRight); c.h = r.height - pt - parseFloat(cs.paddingBottom);
    }
  }
}

function resize() {
  W = root.clientWidth; H = window.innerHeight;
  wide = hasEye && W >= 1000 && H >= 620;
  root.classList.toggle('wide', wide);
  clouds.compact = !wide;
  hush();

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const target = (wide ? clamp(Math.round(W / 240), 6, 11) : W < 520 ? 5 : 6) + coarser;
  cwDev = Math.max(4, Math.round(target * dpr));
  cw = cwDev / dpr;
  root.style.setProperty('--text', `${clamp(12 + cw / 2, 14.5, 18)}px`);
  lineH = Math.round(clamp(12 + cw / 2, 14.5, 18) * 1.6);
  root.style.setProperty('--line', `${lineH}px`);

  if (hasEye) {
    if (wide) {
      // Room is kept above the eye for what it thinks, and below for its label.
      const above = Math.round(3 * 1.35 * clamp(12 + cw / 2, 14.5, 18) + 100), below = 92;
      eye.R = Math.round(Math.min(0.30 * H, 0.21 * W, (H - above - below) / 2));
      eye.cx = clamp(0.035 * W, 28, 90) + eye.R;
      eye.cy = Math.round(clamp(0.47 * H, above + eye.R, H - below - eye.R));
      root.style.setProperty('--legend-left', `${Math.round(eye.cx - eye.R * 0.9)}px`);
      root.style.setProperty('--legend-top', `${Math.round(eye.cy + eye.R * 1.08 + 20)}px`);
    } else {
      eye.R = Math.round(Math.min(0.34 * W, 0.26 * H, 190));
      eye.cx = Math.round(W / 2);
      eye.cy = 26 + eye.R;
      root.style.setProperty('--legend-top', `${Math.round(eye.cy + eye.R * 1.08 + 18)}px`);
      const legend = $('#legend');
      root.style.setProperty('--eye-space', `${Math.round(eye.cy + eye.R * 1.08 + 18 + (legend ? legend.offsetHeight : 0) + 34)}px`);
    }
  }

  // The canvas covers the document, so it must not be what makes the document tall.
  let docH = H;
  if (!wide) {
    for (const el of document.body.children) if (el !== canvas) docH = Math.max(docH, el.getBoundingClientRect().bottom + window.scrollY);
    docH += parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
  }
  const cols = Math.ceil(W / cw), rows = Math.ceil(docH / (2 * cw));
  if (!field || field.cols !== cols || field.rows !== rows || field.cw !== cw) {
    canvas.width = cols * cwDev; canvas.height = rows * cwDev * 2;
    canvas.style.width = `${cols * cw}px`; canvas.style.height = `${rows * cw * 2}px`;
    field = new Field(cols, rows, cw);
    prev = new Uint16Array(cols * rows);
    seedStars();
    buildAtlas();
  }

  measure();
  if (hasEye) {
    // Where the far clouds may drift: clear of the caption, which is small print.
    const legend = $('#legend').getBoundingClientRect(), top = legend.top + scrollY, bottom = legend.bottom + scrollY;
    lanes = wide ? [[16, top - 70]] : [[bottom + 30, docH - 70]];
    clouds.keepOut = { x: eye.cx, y: eye.cy, r: eye.R + 5 };
  }
  if (wide) {
    const legend = $('#legend').getBoundingClientRect();
    region = { x0: eye.cx + eye.R + 30, y0: 10, x1: W - 12, y1: H - 50, caption: { x0: legend.left - 20, y0: legend.top - 12, x1: legend.right + 20, y1: legend.bottom + 12 }, speech: { x0: 0, y0: 0, x1: Math.max(eye.cx + 0.5 * eye.R, 430), y1: eye.cy - eye.R } };
    for (const c of items) fit(c);
    measure();
    arrange();
    for (const c of items) {
      if (c.placed) continue;
      c.placed = true;
      relax(0, true);
    }
  } else {
    for (const c of items) { c.placed = false; c.el.style.transform = ''; fit(c); }
  }
  for (const c of items) Object.assign(c.body, { x: c.x, y: c.y, w: c.w, h: c.h });
}

// How far a cloud's vapour reaches beyond its words (see clouds.js).
function halo(c) {
  const padX = 20 + 0.04 * c.w, padY = 13 + 0.05 * c.h;
  const rb = Math.min(44, 9 + 0.15 * Math.min(c.w + 2 * padX, c.h + 2 * padY));
  return { x: padX + 0.85 * rb + 5, t: padY + 0.95 * rb + 5, b: padY + 0.3 * rb + 5 };
}

// Find every cloud a place. The cloud touched most recently stays where it
// is; the others take the free spot nearest to where they would like to be.
// Nothing may sit on the eye, on its label, or in the patch of sky above it
// where its thoughts go.
function arrange() {
  if (!wide) return;
  const taken = [];
  const hits = (r, q) => r.x0 < q.x1 && q.x0 < r.x1 && r.y0 < q.y1 && q.y0 < r.y1;
  const order = [...items].sort((p, q) => (q.drag ? 1 : 0) - (p.drag ? 1 : 0) || q.open - p.open || q.stamp - p.stamp);
  for (const c of order) {
    const h = c.halo = halo(c);
    const homeX = region.x0 + c.fx * (region.x1 - region.x0) - c.w / 2;
    const homeY = region.y0 + c.fy * (region.y1 - region.y0) - c.h / 2;
    const stay = c.drag || c.stamp > 0;
    const wantX = stay ? c.x : homeX, wantY = stay ? c.y : homeY;
    const minX = eye.cx - eye.R * 0.5 + h.x, maxX = region.x1 - h.x - c.w;
    const minY = region.y0 + h.t, maxY = region.y1 - h.b - c.h;
    // Vapour may mingle; words may not. Each cloud claims a little over half
    // of its halo, so neighbours end up just touching.
    const rectAt = (x, y, f = 0.68) => ({ x0: x - h.x * f, y0: y - h.t * f, x1: x + c.w + h.x * f, y1: y + c.h + h.b * f });
    let best = null, bestCost = Infinity;
    const consider = (x, y) => {
      if (x < minX || x > Math.max(minX, maxX) || y < minY || y > Math.max(minY, maxY)) return;
      const r = rectAt(x, y), full = rectAt(x, y, 1);
      const qx = clamp(eye.cx, full.x0, full.x1), qy = clamp(eye.cy, full.y0, full.y1);
      if (Math.hypot(qx - eye.cx, qy - eye.cy) < eye.R + 6) return;
      if (hits(full, region.caption) || hits(r, region.speech)) return;
      // Overlap is a last resort, priced by how much of it there is.
      let overlap = 0;
      for (const t of taken) if (hits(r, t)) overlap += (Math.min(r.x1, t.x1) - Math.max(r.x0, t.x0)) * (Math.min(r.y1, t.y1) - Math.max(r.y0, t.y0));
      const cost = (x - wantX) ** 2 + (y - wantY) ** 2 + (overlap > 0 ? 1e7 + overlap * 400 : 0);
      if (cost < bestCost) { bestCost = cost; best = { x, y }; }
    };
    if (c.drag) best = { x: c.x, y: c.y };
    else {
      consider(clamp(wantX, minX, Math.max(minX, maxX)), clamp(wantY, minY, Math.max(minY, maxY)));
      for (let y = minY; y <= maxY; y += 20) for (let x = minX; x <= maxX; x += 20) consider(x, y);
      if (!best) best = { x: clamp(wantX, minX, Math.max(minX, maxX)), y: clamp(wantY, minY, Math.max(minY, maxY)) };
    }
    c.tx = best.x; c.ty = best.y;
    taken.push(rectAt(best.x, best.y));
  }
  const b = thought.box;
  if (thought.on && taken.some((t) => hits(t, { x0: b.x - 16, y0: b.y - 12, x1: b.x + b.w + 16, y1: b.y + b.h + 12 }))) hush();
}

function relax(dt, settle = false) {
  const k = settle ? 1 : 1 - Math.exp(-dt * 5.5);
  for (const c of items) {
    if (c.drag) continue;
    c.x += (c.tx - c.x) * k; c.y += (c.ty - c.y) * k;
    if (Math.abs(c.tx - c.x) + Math.abs(c.ty - c.y) < 0.05) { c.x = c.tx; c.y = c.ty; }
  }
}

function setOpen(c, open) {
  if (c.open === open) return;
  c.open = open;
  c.stamp = performance.now();
  c.el.toggleAttribute('data-open', open);
  if (c.btn) c.btn.setAttribute('aria-expanded', String(open));
  fit(c);
  measure();
  if (wide && open) {
    // Make room: on a crowded sky the cloud opened longest ago closes.
    const budget = 0.36 * (region.x1 - region.x0) * (region.y1 - region.y0);
    const opened = items.filter((o) => o.open).sort((p, q) => p.stamp - q.stamp);
    let area = opened.reduce((s, o) => s + (o.w + 110) * (o.h + 110), 0);
    for (const o of opened) {
      if (area <= budget || o === c) continue;
      area -= (o.w + 110) * (o.h + 110);
      o.open = false; o.el.removeAttribute('data-open'); o.btn.setAttribute('aria-expanded', 'false'); fit(o);
    }
    measure();
  }
  arrange();
  if (!wide) queueMicrotask(resize);
}

for (const c of items) {
  c.el.addEventListener('pointerenter', () => { c.hover = true; });
  c.el.addEventListener('pointerleave', () => { c.hover = false; });
  if (!c.btn) continue;
  c.btn.setAttribute('aria-expanded', String(c.open));
  // A press that travels is a drag; one that does not is a click.
  c.btn.addEventListener('pointerdown', (e) => {
    if (!wide || e.button !== 0) return;
    c.drag = { id: e.pointerId, dx: e.pageX - c.x, dy: e.pageY - c.y, x0: e.pageX, y0: e.pageY, moved: false };
    c.btn.setPointerCapture(e.pointerId);
  });
  c.btn.addEventListener('pointermove', (e) => {
    const d = c.drag;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.pageX - d.x0, e.pageY - d.y0) < 6) return;
    d.moved = true;
    c.el.classList.add('dragging');
    c.x = clamp(e.pageX - d.dx, 0, W - c.w); c.y = clamp(e.pageY - d.dy, 10, H - c.h - 10);
    // The eye is solid. A cloud pushed at it slides around.
    const h = c.halo || halo(c), need = eye.R + 8;
    const qx = clamp(eye.cx, c.x - h.x, c.x + c.w + h.x), qy = clamp(eye.cy, c.y - h.t, c.y + c.h + h.b);
    const dist = Math.hypot(qx - eye.cx, qy - eye.cy);
    if (dist < 1) c.x = eye.cx + need + h.x;
    else if (dist < need) { c.x += (qx - eye.cx) / dist * (need - dist); c.y += (qy - eye.cy) / dist * (need - dist); }
    if (dist < need && !d.bumped) { d.bumped = true; flinch(); react('bump', 0.8); }
    c.stamp = performance.now();
    arrange();
  });
  const drop = (e) => {
    const d = c.drag;
    if (!d || d.id !== e.pointerId) return;
    c.el.classList.remove('dragging');
    if (d.moved) {
      // It lives here now.
      c.fx = (c.x + c.w / 2 - region.x0) / (region.x1 - region.x0);
      c.fy = (c.y + c.h / 2 - region.y0) / (region.y1 - region.y0);
      c.swallow = true;
      setTimeout(() => { c.swallow = false; }, 0);
      if (!d.bumped) react('drag', 0.3);
    }
    c.drag = null;
    arrange();
  };
  c.btn.addEventListener('pointerup', drop);
  c.btn.addEventListener('pointercancel', drop);
  c.btn.addEventListener('click', (e) => {
    if (c.swallow) { e.preventDefault(); return; }
    setOpen(c, !c.open);
    if (c.open && LINES.about[c.el.id] && !mind.seen.has(c.el.id) && Math.random() < 0.6) {
      mind.seen.add(c.el.id);
      setTimeout(() => { if (c.open && !mute && !still) speak(pick(LINES.about[c.el.id])); }, 1400);
    }
  });
}

// ------------------------------------------------------- looking at things

const pointer = { x: 0, y: 0, seen: -1e9, inside: false, speed: 0 };
let interest = 0;
let glance = { x: 0, y: 0, until: 0, follow: null };
let reading = [];       // fixations still to come along a line of text
const gazeTarget = { x: 0, y: 0 };
const onEye = (x, y) => Math.hypot(x - eye.cx, y - eye.cy) < eye.R * 0.97;

addEventListener('pointermove', (e) => {
  const now = performance.now();
  const dt = Math.max(1, now - pointer.seen);
  pointer.speed = Math.min(4, Math.hypot(e.pageX - pointer.x, e.pageY - pointer.y) / dt);
  pointer.x = e.pageX; pointer.y = e.pageY; pointer.seen = now; pointer.inside = true;
  interest = e.target instanceof Element && e.target.closest('a, button, textarea') ? 1 : 0;
  stir(now);
}, { passive: true });
addEventListener('pointerdown', (e) => {
  const now = performance.now();
  pointer.x = e.pageX; pointer.y = e.pageY; pointer.seen = now; pointer.inside = true;
  const waking = lids.asleep;
  stir(now);
  // A finger in the eye.
  if (hasEye && !waking && !still && onEye(e.pageX, e.pageY) && e.target instanceof Element && !e.target.closest('.cloud, .legend, a, button')) poke(now);
}, { passive: true });
root.addEventListener('pointerleave', () => { pointer.inside = false; });
addEventListener('keydown', () => stir(performance.now()), { passive: true });
addEventListener('wheel', () => stir(performance.now()), { passive: true });
addEventListener('scroll', () => stir(performance.now()), { passive: true });
// Come back to the tab after a while and it has already nodded off.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !still && performance.now() - lids.active > NAP) lids.at = lids.base = 1; });
addEventListener('focusin', (e) => {
  if (!(e.target instanceof Element) || !e.target.matches(':focus-visible')) return;
  const r = e.target.getBoundingClientRect();
  reading = [];
  glance = { x: r.left + r.width / 2 + scrollX, y: r.top + r.height / 2 + scrollY, until: performance.now() + 6000, follow: null };
});

// Turn to something new. A long way to turn is often covered by a blink.
function glanceAt(x, y, ms, now, follow = null) {
  if (Math.hypot(x - gazeTarget.x, y - gazeTarget.y) > 2.2 * eye.R && rnd() < 0.4) blinkNow(now);
  glance = { x, y, until: now + ms, follow };
}

function look(dt, now) {
  const attending = pointer.inside && now - pointer.seen < 4500;
  if (lids.asleep || lids.drowsy) {
    gazeTarget.x = eye.cx; gazeTarget.y = eye.cy + 0.9 * eye.R;       // eyes roll down in sleep
  } else if (now < glance.until && !attending) {
    if (glance.follow) { glance.x = glance.follow.x + glance.follow.w / 2; glance.y = glance.follow.y + glance.follow.h / 2; }
    gazeTarget.x = glance.x; gazeTarget.y = glance.y;
  } else if (attending || still) {
    reading = [];
    gazeTarget.x = pointer.inside ? pointer.x : eye.cx + eye.R; gazeTarget.y = pointer.inside ? pointer.y : eye.cy;
  } else if (thought.on) {
    gazeTarget.x = eye.cx + 0.25 * eye.R; gazeTarget.y = eye.cy;      // it looks at you when it talks
  } else if (reading.length) {
    const f = reading.shift();
    glance = { x: f.x, y: f.y, until: now + f.ms, follow: null };
  } else {
    // Left alone, the eye reads its own clouds, watches the others go by,
    // and sometimes looks at you.
    const r = rnd();
    const open = items.filter((c) => c.open && c.h > 3 * lineH);
    const afloat = drifters.filter((d) => d.fade > 0.9).map((d) => d.body).filter((b) => b.w > 2 && b.x > 0 && b.x + b.w < W);
    if (r < 0.3 && open.length) {
      // Reading: short hops along a line, then back to the start of the next.
      const c = open[(rnd() * open.length) | 0];
      const first = 1 + ((rnd() * Math.max(1, c.h / lineH - 3)) | 0);
      for (let line = 0, n = 2 + ((rnd() * 3) | 0); line < n; line++) {
        for (let x = c.x + 14; x < c.x + c.w - 8; x += 50 + rnd() * 50) reading.push({ x, y: c.y + (first + line + 0.5) * lineH, ms: 170 + rnd() * 150 });
      }
    } else if (r < 0.5 && items.length) {
      const c = items[(rnd() * items.length) | 0];
      glanceAt(c.x + c.w * (0.2 + 0.6 * rnd()), c.y + c.h * rnd(), 700 + rnd() * 2400, now);
    } else if (r < 0.7 && afloat.length) {
      const b = afloat[(rnd() * afloat.length) | 0];
      glanceAt(b.x + b.w / 2, b.y + b.h / 2, 1800 + rnd() * 3200, now, b);
      const d = drifters.find((q) => q.body === b);
      if (rnd() < 0.12) react('drifting', 1, false, { v: d.speed, lap: Math.max(1, d.span / d.speed / 60), kind: d.name[0] });
    } else if (r < 0.87) {
      glanceAt(eye.cx, eye.cy, 1500 + rnd() * 2500, now);
    } else {
      glanceAt(rnd() * W, rnd() * H * 0.8, 500 + rnd() * 1500, now);
    }
  }
  // Direction to the target, as if it floated a little in front of the page.
  let dx = gazeTarget.x - eye.cx, dy = gazeTarget.y - eye.cy;
  const dist = Math.hypot(dx, dy) || 1;
  const angle = Math.min(0.66, Math.atan(dist / (2.6 * eye.R)) * 1.25);
  dx = dx / dist * Math.sin(angle); dy = dy / dist * Math.sin(angle);
  const g = eye.gaze, k = 1 - Math.exp(-dt * (lids.asleep ? 1.5 : attending ? 16 : 11));
  let gx = g[0] + (dx - g[0]) * k, gy = g[1] + (dy - g[1]) * k;
  // Arrive exactly, so that a resting eye is the same on every machine.
  if (Math.abs(dx - gx) + Math.abs(dy - gy) < 2e-4) { gx = dx; gy = dy; }
  if (!still) { gx += 0.0025 * Math.sin(clock * 7.1); gy += 0.0025 * Math.sin(clock * 5.3 + 1); } // tremor
  const gz = Math.sqrt(Math.max(0.05, 1 - gx * gx - gy * gy));
  eye.gaze = [gx, gy, gz];
}

let dilation = 0, dilationV = 0;
function breathe(dt) {
  const near = pointer.inside ? clamp(1.6 - Math.hypot(pointer.x - eye.cx, pointer.y - eye.cy) / eye.R, 0, 1) : 0;
  let want = 0.55 * interest + 0.5 * Math.min(1, pointer.speed) - 0.5 * near + 0.4 * night; // wider in the dark
  if (!still) want += 0.12 * Math.sin(clock * 1.3 + eye.p.phase) + 0.06 * Math.sin(clock * 0.47);
  mind.dizzy += (clamp((pointer.speed - 0.9) / 1.6, 0, 1) - mind.dizzy) * (1 - Math.exp(-dt * 1.6));
  pointer.speed *= Math.exp(-dt * 5);
  dilationV += (46 * (want - dilation) - 10 * dilationV) * dt;
  dilation += dilationV * dt;
  if (Math.abs(want - dilation) < 2e-4 && Math.abs(dilationV) < 2e-3) { dilation = want; dilationV = 0; }
  eye.dilation = dilation;
}

// ------------------------------------------------------------------- lids

const lids = { at: 0, base: 0, until: 0, shut: 0, then: null, next: 3000, active: performance.now(), drowsy: false, asleep: false };
const NAP = 90000;      // left alone this long, in ms, it goes to sleep
const blinkGap = () => 2.6 + 4.6 * (1 - (eye.p ? eye.p.nerves : 0.5)); // seconds, on average
const blinkNow = (now, hold = 30) => { lids.until = Math.max(lids.until, now + 75 + hold); };
function flinch() { const now = performance.now(); blinkNow(now, 110); dilationV -= 5; }

// Anything the visitor does keeps it awake, or wakes it.
function stir(now) {
  const was = lids.asleep;
  lids.active = now;
  if (!was) return;
  lids.asleep = lids.drowsy = false;
  mind.slept = (now - (lids.since || now)) / 1000;
  lids.next = now + 600;
  dilationV += 7;
  hush();
  mind.next = now + 60000 * Math.random() + 15000;
  setTimeout(() => react('wake', 0.75, true), 450);
}

function poke(now) {
  mind.pokes = now - mind.poked < 7000 ? mind.pokes + 1 : 1;
  mind.poked = now;
  const level = Math.min(3, mind.pokes);
  blinkNow(now, 60 + 80 * level);
  if (level === 3) lids.shut = now + 2600;
  dilationV -= 6;
  if (!mute) speak(pick(LINES.poke[level - 1], { dist: Math.hypot(pointer.x - eye.cx, pointer.y - eye.cy) / cw }), { urgent: true });
}

function blinking(dt, now) {
  if (still) {
    if (lids.then) { const f = lids.then; lids.then = null; f(); }
    lids.at = lids.base = eye.lid = 0; eye.swell = 1; lids.active = now; lids.drowsy = lids.asleep = false;
    return;
  }
  const idle = now - lids.active;
  const drowsy = idle > NAP * 0.65, asleep = idle > NAP;
  if (drowsy && !lids.drowsy) react('drowsy', 0.6);
  if (asleep && !lids.asleep) { hush(); mind.next = now + 5000; lids.since = now; }
  lids.drowsy = drowsy; lids.asleep = asleep;

  // The resting position: open; half shut when drowsy or dizzy; shut in sleep.
  const rest = asleep ? 1 : drowsy ? 0.44 : clamp((mind.dizzy - 0.3) * 0.75, 0, 0.36);
  lids.base += (rest - lids.base) * (1 - Math.exp(-dt * (rest > lids.base ? (asleep ? 1.1 : 2.5) : 9)));
  if (Math.abs(rest - lids.base) < 2e-3) lids.base = rest;

  if (!drowsy && now > lids.next) {
    blinkNow(now);
    lids.next = now + (Math.random() < 0.14 ? 300 : blinkGap() * 1000 * (0.45 + 1.1 * Math.random())); // now and then, twice
  }
  const want = now < lids.until || now < lids.shut || lids.then ? 1 : lids.base;
  lids.at += clamp(want - lids.at, -dt / 0.19, dt / 0.075);
  if (lids.then && lids.at > 0.99) { const f = lids.then; lids.then = null; f(); }
  if (lids.at > 0.9 && !lids.closed) { lids.closed = true; mind.blinks++; } else if (lids.at < 0.5) lids.closed = false;
  eye.lid = lids.at;
  eye.swell = 1 + 0.013 * lids.base * lids.base * Math.sin(clock * 1.15);
}

// ----------------------------------------------------------------- speech

const mind = { next: 2400, greeting: 'hello', said: new Set(), seen: new Set(), pokes: 0, poked: -1e9, dizzy: 0, dizzied: -1e9, stared: -1e9, worn: performance.now(), blinks: 0, slept: 0, held: 0, heldAt: 0 };
let mute = false;

// How long between unprompted thoughts, in ms, for this key.
const museGap = () => 24000 + 66000 * (1 - (eye.p.voice - MUTE) / (1 - MUTE));

// What the eye can measure at this instant, for its lines to quote.
function moment(extra) {
  const { glyph, tone } = field, now = performance.now();
  let cells = 0, semis = 0;
  for (let i = 0; i < glyph.length; i++) {
    const t = tone[i];
    if (!glyph[i] || t === TONE.CLOUD || t === TONE.MIST || t === TONE.FAINT) continue;
    cells++;
    if (glyph[i] === 27) semis++; // ';'
  }
  const p = eye.p, info = eye.info, hour = new Date().getHours();
  const outer = TINTS[p.tint].name, inner = TINTS[p.inner].name;
  return {
    name: p.name, digits: seed.length,
    age: Math.max(1, (now - mind.worn) / 1000), blinks: mind.blinks,
    cells, semis,
    pupil: Math.round(info.pupil * 100),
    spirals: [Math.max(...info.spirals), Math.min(...info.spirals)],
    steps: info.steps, u: `(${info.u[0]}, ${info.u[1]})`,
    sun: sunText(), time: torontoTime(),
    daypart: hour < 5 ? 'evening' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening',
    stars: stars.filter((st) => st.rank <= night).length,
    adrift: drifters.filter((d) => d.fade > 0.5 && d.body.w > 2 && d.body.x + d.body.w > 0 && d.body.x < W).length,
    tints: outer === inner ? outer : `${outer} and ${inner}`,
    pupilKind: PUPILS[p.pupil.kind],
    slept: mind.slept, held: mind.held,
    ...extra,
  };
}

// Choose a line that has not been used and that applies, and fill it in.
function pick(lines, extra) {
  const m = moment(extra);
  const fresh = lines.filter((l) => !mind.said.has(l));
  const pool = fresh.length ? fresh : lines;
  for (let tries = 0; tries < 8; tries++) {
    const line = pool[(Math.random() * pool.length) | 0];
    const text = typeof line === 'function' ? line(m) : line;
    if (text) { mind.said.add(line); return text; }
  }
  return null;
}

// Somewhere near the eye with nothing in it, or null.
function findRoom(w, h) {
  const hl = halo({ w, h });
  const hits = (r, q) => r.x0 < q.x1 && q.x0 < r.x1 && r.y0 < q.y1 && q.y0 < r.y1;
  const busy = items.map((c) => { const k = c.halo || halo(c); return { x0: c.tx - k.x * 0.8, y0: c.ty - k.t * 0.8, x1: c.tx + c.w + k.x * 0.8, y1: c.ty + c.h + k.b * 0.8 }; });
  busy.push(region.caption);
  // It would like to sit just above the eye, like in the comics.
  const ax = eye.cx + 0.12 * eye.R, ay = eye.cy - eye.R - hl.b - h / 2 - 6;
  let best = null, bestCost = (1.25 * eye.R) ** 2;
  for (let y = 6 + hl.t; y <= H - 44 - hl.b - h; y += 14) {
    for (let x = 6 + hl.x; x <= W - 6 - hl.x - w; x += 14) {
      const cost = (x + w / 2 - ax) ** 2 + (y + h / 2 - ay) ** 2;
      if (cost >= bestCost) continue;
      const r = { x0: x - hl.x, y0: y - hl.t, x1: x + w + hl.x, y1: y + h + hl.b };
      if (Math.hypot(clamp(eye.cx, r.x0, r.x1) - eye.cx, clamp(eye.cy, r.y0, r.y1) - eye.cy) < eye.R + 12) continue;
      if (busy.some((q) => hits(r, q))) continue;
      bestCost = cost; best = { x, y };
    }
  }
  return best;
}

function speak(text, { urgent = false } = {}) {
  const el = thought.el, now = performance.now();
  if (!hasEye || !el || !text || still || mute || document.hidden) return false;
  if (!urgent && (thought.on || now - thought.last < 2500)) return false;
  el.textContent = text;
  if (wide) {
    const w = el.offsetWidth, h = el.offsetHeight;
    const spot = findRoom(w, h);
    if (!spot) return false;                 // no room to think
    thought.box = { x: spot.x, y: spot.y, w, h };
    el.style.transform = `translate3d(${spot.x}px, ${spot.y}px, 0)`;
    // The puffs: from the edge of the eye to the nearest part of the thought.
    const px = clamp(eye.cx, spot.x - 16, spot.x + w + 16), py = clamp(eye.cy, spot.y - 12, spot.y + h + 12);
    const d = Math.hypot(px - eye.cx, py - eye.cy), ux = (px - eye.cx) / d, uy = (py - eye.cy) / d;
    const gap = d - eye.R - 12;
    thought.trail.forEach((t, i) => {
      const f = [0.14, 0.46, 0.8][i];
      t.cx = eye.cx + ux * (eye.R + 12 + gap * f); t.cy = eye.cy + uy * (eye.R + 12 + gap * f);
      t.want = gap > 34 ? 4.5 + 3.2 * i : 0;
      t.r = 0;
    });
    if (!thought.on) Object.assign(thought.body, { x: spot.x + w / 2, y: spot.y + h / 2, w: 0, h: 0 });
  } else {
    el.style.transform = '';
  }
  el.classList.add('on');
  thought.on = true; thought.born = now;
  thought.until = now + 2300 + 62 * text.length;
  return true;
}

function hush() {
  if (!thought.on) return;
  thought.on = false;
  thought.last = performance.now();
  thought.el.classList.remove('on');
}

// Say something from a pool, perhaps.
function react(pool, chance = 1, urgent = false, extra = null) {
  return Math.random() < chance && !mute && !still && speak(pick(LINES[pool], extra), { urgent });
}

function think(dt, now) {
  if (thought.on && (now > thought.until || still)) hush();
  // The vapour of a thought grows out from the eye, and thins when it is done.
  const b = thought.body, box = thought.box, on = thought.on && wide;
  const k = 1 - Math.exp(-dt * (on ? 7 : 9));
  const want = on && now - thought.born > 240 ? box : { x: box.x + box.w / 2, y: box.y + box.h / 2, w: 0, h: 0 };
  b.x += (want.x - b.x) * k; b.y += (want.y - b.y) * k; b.w += (want.w - b.w) * k; b.h += (want.h - b.h) * k;
  if (!on && b.w < 2) b.w = b.h = 0;
  thought.trail.forEach((t, i) => {
    const target = on && now - thought.born > 90 * i ? t.want : 0;
    t.r += (target - t.r) * (1 - Math.exp(-dt * 12));
    if (!on && t.r < 1.5) t.r = 0;
  });

  if (still || mute || thought.on) return;
  if (mind.dizzy > 0.62 && now - mind.dizzied > 30000) { mind.dizzied = now; react('fast', 0.8); return; }
  if (pointer.inside && onEye(pointer.x, pointer.y) && now - pointer.seen > 3800 && now - pointer.seen < 9000 && now - mind.stared > 60000) { mind.stared = now; react('stare', 0.8); return; }
  if (now < mind.next) return;
  // An unprompted thought. Talkative keys have them more often.
  let ok;
  if (lids.asleep) ok = react('dream', 0.7);
  else if (mind.greeting) { ok = react(mind.greeting, mind.greeting === 'hello' ? 0.85 : 0.55); mind.greeting = null; }
  else {
    const pool = [...LINES.musing, ...(night > 0.6 ? LINES.night : night < 0.05 ? LINES.day : []), ...(eye.p.pupil.kind ? LINES.odd : [])];
    ok = speak(pick(pool));
  }
  mind.next = now + (lids.asleep ? 9000 + 9000 * Math.random() : (ok ? museGap() : 6000) * (0.7 + 0.6 * Math.random()));
}

// ------------------------------------------------------------------ frame

let last = performance.now(), cost = 0, frames = 0, perf = 0, signature = '';

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!still) clock += dt;

  if (hasEye) { look(dt, now); breathe(dt); blinking(dt, now); think(dt, now); }
  if (wide) {
    relax(dt);
    for (const c of items) c.el.style.transform = `translate3d(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px, 0)`;
  }
  if (hasEye) drift(dt);
  // The vapour follows its words with a little lag.
  const k = 1 - Math.exp(-dt * 11);
  let moving = 0;
  for (const c of items) {
    const b = c.body;
    // A closed cloud swells a little when the pointer is on it.
    const puff = c.hover && !c.open && c.btn ? 7 : 0;
    const tx = c.x - puff, ty = c.y - puff * 0.6, tw = c.w + 2 * puff, th = c.h + 1.2 * puff;
    const gap = Math.abs(tx - b.x) + Math.abs(ty - b.y) + Math.abs(tw - b.w) + Math.abs(th - b.h);
    if (gap < 0.05) { if (gap > 0) moving += 1; b.x = tx; b.y = ty; b.w = tw; b.h = th; continue; }
    moving += gap;
    b.x += (tx - b.x) * k; b.y += (ty - b.y) * k; b.w += (tw - b.w) * k; b.h += (th - b.h) * k;
  }
  clouds.pointer = pointer.inside ? pointer : null;
  moving += thought.body.w + thought.trail[2].r;

  // Nothing moved since the last frame: leave the picture alone.
  const sig = [clock, eye.gaze[0], eye.gaze[1], dilation, eye.lid, clouds.pointer ? pointer.x + ',' + pointer.y : '', eye.p && eye.p.hex, night, field.cols, field.rows].join('|');
  if (sig === signature && moving === 0) return;
  signature = sig;

  const t0 = performance.now();
  field.clear();
  if (hasEye) { paintSky(field, drifters, clock); eye.render(field); }
  clouds.render(field, clock);
  field.resolve();
  drawStars();
  paint();
  describe();

  // If this machine cannot keep up, use bigger characters.
  cost += performance.now() - t0;
  if (++frames === 45) {
    perf = cost / frames;
    if (cost / frames > 15 && coarser < 4) { coarser++; resize(); }
    cost = 0; frames = 0;
  }
}

// ----------------------------------------------------------- everything else

function almanac() {
  const forced = query.get('sun');
  const elevation = forced !== null && forced !== '' && isFinite(+forced) ? +forced : sunElevation();
  const tint = skyAt(elevation);
  night = tint.night;
  sunNow = elevation;
  root.style.setProperty('--sky-top', tint.top);
  root.style.setProperty('--sky-bottom', tint.bottom);
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = tint.top;
  const el = $('#almanac');
  if (el) {
    el.textContent = `Toronto, ${torontoTime()}. The sun is ${sunText()}.`;
  }
}

const say = (text) => { const s = $('#status'); if (s) { s.textContent = ''; setTimeout(() => { s.textContent = text; }, 30); } };

document.addEventListener('click', async (e) => {
  const el = e.target instanceof Element ? e.target.closest('[data-do]') : null;
  if (!el) return;
  if (el.dataset.do === 'another') {
    setSeed(freshSeed(), { animate: true, push: true });
    say('A new key pair, and a new eye.');
  } else if (el.dataset.do === 'keep') {
    const label = el.textContent;
    try { await navigator.clipboard.writeText(location.href); el.textContent = 'copied'; say('Link copied.'); react('keep', 0.7, true); }
    catch { el.textContent = 'copy it from the address bar'; }
    setTimeout(() => { el.textContent = label; }, 1800);
  } else if (el.dataset.do === 'still') {
    still = !still;
    el.setAttribute('aria-pressed', String(still));
    say(still ? 'Holding still.' : 'Moving again.');
    if (still) { hush(); mind.heldAt = performance.now(); }
    else { mind.held = (performance.now() - mind.heldAt) / 1000; lids.next = performance.now() + 500; setTimeout(() => react('resume', 0.7), 900); }
  }
});

addEventListener('popstate', () => { const n = readSeed(); if (n && n !== seed) setSeed(n, { animate: true }); });
addEventListener('hashchange', () => { const n = readSeed(); if (n && n !== seed) setSeed(n, { animate: true }); });
// The composition never scrolls; if focus drags it sideways, put it back.
addEventListener('scroll', () => { if (wide && (scrollX || scrollY)) scrollTo(0, 0); }, { passive: true });
motion.addEventListener('change', () => { still = motion.matches; const b = $('[data-do="still"]'); if (b) b.setAttribute('aria-pressed', String(still)); });

// ------------------------------------------------------------------ start

if (hasEye) {
  seed = readSeed() || freshSeed();
  key = forge(seed);
  eye.p = key.params;
  if (location.hash.slice(1) !== seed) history.replaceState(null, '', '#' + seed);
  mute = eye.p.voice < MUTE;
  rnd = mulberry32(eye.p.idleSeed);
  root.style.setProperty('--tint', TINTS[eye.p.tint].css);
  brew();
}
for (const b of $$('[data-do="still"]')) b.setAttribute('aria-pressed', String(still));
almanac();
setInterval(almanac, 60000);
resize();
if (hasEye) { eye.prepare(); describe(true); }

let resizeTimer = 0;
const resizeSoon = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 60); };
addEventListener('resize', resizeSoon);
new ResizeObserver(() => { if (root.clientWidth !== W) resizeSoon(); }).observe(root);
new ResizeObserver(() => { if (!wide) resize(); }).observe($('#sky') || document.body);
for (const c of items) new ResizeObserver(() => { if (wide) { measure(); arrange(); } }).observe(c.el);
document.fonts.ready.then(() => { buildAtlas(); resize(); });
requestAnimationFrame(frame);

// For people who open the console.
window.eye = {
  get seed() { return seed; },
  get publicKey() { return key.publicKey; },
  get params() { return eye.p; },
  get lattice() { return { ...eye.info, public: eye.p.lattice.basis }; },
  another: () => setSeed(freshSeed(), { animate: true, push: true }),
  wear: (n) => setSeed(String(n).toLowerCase(), { animate: true, push: true }),
  text: () => field.toString(),
  say: (words) => speak(String(words), { urgent: true }),
  blink: () => blinkNow(performance.now()),
  sleep: () => { lids.active = performance.now() - NAP - 1; },
  get ms() { return perf; },
};
console.log('eye.text() returns the picture as plain text. eye.publicKey is the key it was drawn from,\nand eye.lattice is the basis the iris is using. eye.wear("00") grows the key and the eye from seed 00.\neye.say("…"), eye.blink() and eye.sleep() do what they say. The source is not minified.');
