// The page: one canvas of characters, some paragraphs floating over it, and
// the plumbing between them.

import { Field } from './ascii.js';
import { Eye, TONE } from './eye.js';
import { Clouds, makePuffs } from './clouds.js';
import { keypair, derive, mulberry32, TINTS, STYLES, PUPILS } from './seed.js';
import { encapsulate, decapsulate } from './mlkem.js';
import { hex, unhex } from './keccak.js';
import { BASELINE } from './glyphs.js';
import { sunElevation, torontoTime, skyAt } from './sky.js';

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
const clouds = new Clouds();
let field = null, prev = null;
let W = 0, H = 0, cw = 6, cwDev = 6, wide = false, coarser = 0;
let still = motion.matches;
let clock = 0;          // seconds of ambient time; stops while holding still
let night = 0;

// ---------------------------------------------------------------- the eye

let seed = '';          // 16 random bytes, in hex; also the URL fragment
let key = null;         // what was grown from it: the key pair, and proof that it works
let rnd = Math.random;
let blink = null;       // { at, to } while one eye is being swapped for another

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
  rnd = mulberry32(eye.p.idleSeed);
  root.style.setProperty('--tint', TINTS[eye.p.tint].css);
  buildAtlas();
  describe(true);
}

function setSeed(next, { animate = false, push = false } = {}) {
  seed = next;
  const forged = forge(seed);
  if (push) history.pushState(null, '', '#' + seed);
  else if (location.hash.slice(1) !== seed) history.replaceState(null, '', '#' + seed);
  if (animate && eye.p && !still) blink = { at: performance.now(), to: forged };
  else wear(forged);
}

// What the page says about the key and the eye it is showing.
let said = '';
function describe(force = false) {
  const p = eye.p, info = eye.info;
  if (!p || !key || !info.u) return;
  const state = p.hex + info.u + info.v;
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
    spirals: `${Math.max(...info.spirals)} and ${Math.min(...info.spirals)}`,
    secret: key.works ? `${key.secret}…` : 'different answers, which should worry everyone',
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
// Two clouds with nothing to say, for company.
const drifters = hasEye ? [0, 1].map((i) => ({ body: { x: 0, y: 0, w: 0, h: 0, puffs: makePuffs(0xc10d + i * 31) }, speed: 5 + i * 4, lane: 0.07 + i * 0.5, size: 1 - i * 0.3, offset: 0.2 + i * 0.5 })) : [];
clouds.bodies = [...items.map((c) => c.body), ...drifters.map((d) => d.body)];

let region = { x0: 0, y0: 0, x1: 0, y1: 0, caption: { x0: 0, y0: 0, x1: 0, y1: 0 } };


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
  wide = hasEye && W >= 900 && H >= 540;
  root.classList.toggle('wide', wide);
  clouds.compact = !wide;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const target = (wide ? clamp(Math.round(W / 240), 6, 11) : W < 520 ? 5 : 6) + coarser;
  cwDev = Math.max(4, Math.round(target * dpr));
  cw = cwDev / dpr;
  root.style.setProperty('--text', `${clamp(12 + cw / 2, 14.5, 18)}px`);
  root.style.setProperty('--line', `${Math.round(clamp(12 + cw / 2, 14.5, 18) * 1.6)}px`);

  if (hasEye) {
    if (wide) {
      eye.R = Math.round(Math.min(0.30 * H, 0.21 * W));
      eye.cx = clamp(0.035 * W, 28, 90) + eye.R;
      eye.cy = Math.round(Math.min(0.47 * H, H - eye.R - 112));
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
  if (wide) {
    const legend = $('#legend').getBoundingClientRect();
    region = { x0: eye.cx + eye.R + 30, y0: 10, x1: W - 12, y1: H - 50, caption: { x0: legend.left - 20, y0: legend.top - 12, x1: legend.right + 20, y1: legend.bottom + 12 } };
    arrange();
    for (const c of items) {
      if (c.placed) continue;
      c.placed = true;
      relax(0, true);
    }
  } else {
    for (const c of items) { c.placed = false; c.el.style.transform = ''; }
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
// Nothing may sit on the eye or on its caption.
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
      if (hits(full, region.caption)) return;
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
  measure();
  if (wide && open) {
    // Make room: on a crowded sky the cloud opened longest ago closes.
    const budget = 0.36 * (region.x1 - region.x0) * (region.y1 - region.y0);
    const opened = items.filter((o) => o.open).sort((p, q) => p.stamp - q.stamp);
    let area = opened.reduce((s, o) => s + (o.w + 110) * (o.h + 110), 0);
    for (const o of opened) {
      if (area <= budget || o === c) continue;
      area -= (o.w + 110) * (o.h + 110);
      o.open = false; o.el.removeAttribute('data-open'); o.btn.setAttribute('aria-expanded', 'false');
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
    }
    c.drag = null;
    arrange();
  };
  c.btn.addEventListener('pointerup', drop);
  c.btn.addEventListener('pointercancel', drop);
  c.btn.addEventListener('click', (e) => {
    if (c.swallow) { e.preventDefault(); return; }
    setOpen(c, !c.open);
  });
}

// ------------------------------------------------------- looking at things

const pointer = { x: 0, y: 0, seen: -1e9, inside: false, speed: 0 };
let interest = 0;
let glance = { x: 0, y: 0, until: 0 };
const gazeTarget = { x: 0, y: 0 };

addEventListener('pointermove', (e) => {
  const now = performance.now();
  const dt = Math.max(1, now - pointer.seen);
  pointer.speed = Math.min(4, Math.hypot(e.pageX - pointer.x, e.pageY - pointer.y) / dt);
  pointer.x = e.pageX; pointer.y = e.pageY; pointer.seen = now; pointer.inside = true;
  interest = e.target instanceof Element && e.target.closest('a, button, textarea') ? 1 : 0;
}, { passive: true });
addEventListener('pointerdown', (e) => { pointer.x = e.pageX; pointer.y = e.pageY; pointer.seen = performance.now(); pointer.inside = true; }, { passive: true });
root.addEventListener('pointerleave', () => { pointer.inside = false; });
addEventListener('focusin', (e) => {
  if (!(e.target instanceof Element) || !e.target.matches(':focus-visible')) return;
  const r = e.target.getBoundingClientRect();
  glance = { x: r.left + r.width / 2 + scrollX, y: r.top + r.height / 2 + scrollY, until: performance.now() + 6000 };
});

function look(dt, now) {
  const attending = pointer.inside && now - pointer.seen < 4500;
  if (now < glance.until && !attending) {
    gazeTarget.x = glance.x; gazeTarget.y = glance.y;
  } else if (attending || still) {
    gazeTarget.x = pointer.inside ? pointer.x : eye.cx + eye.R; gazeTarget.y = pointer.inside ? pointer.y : eye.cy;
  } else if (now > glance.until) {
    // Left alone, the eye reads its own clouds, and sometimes looks at you.
    const r = rnd();
    if (r < 0.62 && items.length) {
      const c = items[(rnd() * items.length) | 0];
      glance = { x: c.x + c.w * (0.2 + 0.6 * rnd()), y: c.y + c.h * rnd(), until: now + 700 + rnd() * 2400 };
    } else if (r < 0.8) {
      glance = { x: eye.cx, y: eye.cy, until: now + 1500 + rnd() * 2500 };
    } else {
      glance = { x: rnd() * W, y: rnd() * H * 0.8, until: now + 500 + rnd() * 1500 };
    }
  }
  // Direction to the target, as if it floated a little in front of the page.
  let dx = gazeTarget.x - eye.cx, dy = gazeTarget.y - eye.cy;
  const dist = Math.hypot(dx, dy) || 1;
  const angle = Math.min(0.66, Math.atan(dist / (2.6 * eye.R)) * 1.25);
  dx = dx / dist * Math.sin(angle); dy = dy / dist * Math.sin(angle);
  const g = eye.gaze, k = 1 - Math.exp(-dt * (attending ? 16 : 11));
  let gx = g[0] + (dx - g[0]) * k, gy = g[1] + (dy - g[1]) * k;
  // Arrive exactly, so that a resting eye is the same on every machine.
  if (Math.abs(dx - gx) + Math.abs(dy - gy) < 2e-4) { gx = dx; gy = dy; }
  if (!still) { gx += 0.0025 * Math.sin(clock * 7.1); gy += 0.0025 * Math.sin(clock * 5.3 + 1); } // tremor
  const gz = Math.sqrt(Math.max(0.05, 1 - gx * gx - gy * gy));
  eye.gaze = [gx, gy, gz];
}

let dilation = 0, dilationV = 0;
function breathe(dt, now) {
  let want = 0;
  if (blink) {
    const t = (now - blink.at) / 620;
    if (t >= 0.5 && blink.to) { wear(blink.to); blink.to = null; }
    if (t >= 1) blink = null; else want = 4.4;
  }
  if (!blink) {
    const near = pointer.inside ? clamp(1.6 - Math.hypot(pointer.x - eye.cx, pointer.y - eye.cy) / eye.R, 0, 1) : 0;
    want = 0.55 * interest + 0.5 * Math.min(1, pointer.speed) - 0.5 * near;
    if (!still) want += 0.12 * Math.sin(clock * 1.3 + eye.p.phase) + 0.06 * Math.sin(clock * 0.47);
    pointer.speed *= Math.exp(-dt * 5);
  }
  const k = blink ? 240 : 46, damp = blink ? 30 : 10;
  dilationV += (k * (want - dilation) - damp * dilationV) * dt;
  dilation += dilationV * dt;
  if (!blink && Math.abs(want - dilation) < 2e-4 && Math.abs(dilationV) < 2e-3) { dilation = want; dilationV = 0; }
  eye.dilation = dilation;
}

// ------------------------------------------------------------------ frame

let last = performance.now(), cost = 0, frames = 0, perf = 0, signature = '';

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!still) clock += dt;

  if (hasEye) { look(dt, now); breathe(dt, now); }
  if (wide) {
    relax(dt);
    for (const c of items) c.el.style.transform = `translate3d(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px, 0)`;
    drifters.forEach((d) => {
      const span = W + 500;
      d.body.w = 110 * d.size; d.body.h = 22 * d.size;
      d.body.x = ((clock * d.speed + d.offset * span) % span) - 250;
      d.body.y = 30 + d.lane * (H * 0.55) + 6 * Math.sin(clock * 0.2 + d.offset * 9);
    });
  }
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

  // Nothing moved since the last frame: leave the picture alone.
  const sig = [clock, eye.gaze[0], eye.gaze[1], dilation, clouds.pointer ? pointer.x + ',' + pointer.y : '', eye.p && eye.p.hex, night, field.cols, field.rows].join('|');
  if (sig === signature && moving === 0) return;
  signature = sig;

  const t0 = performance.now();
  field.clear();
  if (hasEye) eye.render(field);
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
  const sky = skyAt(elevation);
  night = sky.night;
  root.style.setProperty('--sky-top', sky.top);
  root.style.setProperty('--sky-bottom', sky.bottom);
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = sky.top;
  const el = $('#almanac');
  if (el) {
    const where = elevation > 0 ? 'above' : 'below';
    el.textContent = `The sky is Toronto’s. ${torontoTime()} there, sun ${Math.abs(elevation).toFixed(1)}° ${where} the horizon.`;
  }
}

const say = (text) => { const s = $('#status'); if (s) { s.textContent = ''; setTimeout(() => { s.textContent = text; }, 30); } };

document.addEventListener('click', async (e) => {
  const el = e.target instanceof Element ? e.target.closest('[data-do]') : null;
  if (!el) return;
  if (el.dataset.do === 'another') {
    setSeed(freshSeed(), { animate: true, push: true });
    say('A new key, and a new eye.');
  } else if (el.dataset.do === 'keep') {
    const label = el.textContent;
    try { await navigator.clipboard.writeText(location.href); el.textContent = 'copied'; say('Link copied.'); }
    catch { el.textContent = 'it is in the address bar'; }
    setTimeout(() => { el.textContent = label; }, 1800);
  } else if (el.dataset.do === 'still') {
    still = !still;
    el.setAttribute('aria-pressed', String(still));
    say(still ? 'Holding still.' : 'Moving again.');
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
  rnd = mulberry32(eye.p.idleSeed);
  root.style.setProperty('--tint', TINTS[eye.p.tint].css);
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
  get ms() { return perf; },
};
console.log('You opened the console, so: eye.text() returns the picture as plain text,\neye.publicKey is the key it was drawn from, eye.lattice is the basis the iris is using,\nand eye.wear("00") grows the key and the eye from seed 00.\nThe source is not minified. There was nothing to minify it with.');
