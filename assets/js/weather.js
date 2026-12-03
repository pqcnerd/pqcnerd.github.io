// The clouds with nothing written in them.
//
// There are five kinds, at five heights. Higher ones are fainter and slower.
//
//   cumulus       a heap with a flat base: circles joined by a smooth
//                 minimum, cut off underneath, with the inner arcs a person
//                 would draw where one heap overlaps the next
//   humilis       the same, small and far away
//   altocumulus   a mackerel sky. The cloudlets sit on a lattice, and the
//                 lattice is the one in the eye's iris, reduced: each sample
//                 finds its cloudlet by solving the closest-vector problem
//   cirrus        ice. Strands combed along a curve that hooks at one end
//   stratus       a thin sheet in level layers
//
// Which of them are out is drawn from the date (see forecast), so the sky
// is the same all day and different tomorrow.

import { SUB, SX, SY } from './ascii.js';
import { TONE } from './eye.js';
import { mulberry32 } from './seed.js';
import { reduce, makeCvp } from './lattice.js';
import { noise } from './clouds.js';

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h); };
const TAU = Math.PI * 2;

export const KINDS = {
  cumulus: { depth: 0.92, lanes: [0.04, 1], tilt: 0.12, name: ['cumulus cloud', 'cumulus clouds'] },
  humilis: { depth: 0.5, lanes: [0.1, 0.95], tilt: 0.12, name: ['small cumulus', 'small cumulus'] },
  stratus: { depth: 0.4, lanes: [0.5, 1], tilt: 0.25, name: ['sheet of stratus', 'sheets of stratus'] },
  altocumulus: { depth: 0.28, lanes: [0.08, 0.7], tilt: 0.3, name: ['field of altocumulus', 'fields of altocumulus'] },
  cirrus: { depth: 0.14, lanes: [0, 0.5], tilt: 0.25, name: ['streak of cirrus', 'streaks of cirrus'] },
};

// A heap of circles on a flat base. Returns the signed distance and, in
// out[1], how strongly an inner arc should be drawn here.
function cumulus(rnd, small) {
  const width = small ? 70 + 60 * rnd() : 150 + 190 * rnd();
  const n = Math.max(3, Math.round(width / (small ? 30 : 52)));
  const lobes = [];
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5 + (rnd() - 0.5) * 0.5) / n;
    const r = (small ? 9 : 16) + (small ? 12 : 30) * Math.sin(Math.PI * f) ** 0.8 * (0.7 + 0.5 * rnd());
    lobes.push([(f - 0.5) * (width - 2 * r), -0.5 * r, r]);
  }
  // One or two towers on top of the larger ones.
  for (let i = small ? 9 : 0; i < 2 && rnd() < 0.7; i++) {
    const base = lobes[1 + ((rnd() * (n - 2)) | 0)], r = base[2] * (0.6 + 0.25 * rnd());
    lobes.push([base[0] + (rnd() - 0.5) * base[2], base[1] - base[2] * 0.75, r]);
  }
  let top = 0;
  for (const [, y, r] of lobes) top = Math.min(top, y - r);
  const mid = top / 2, k = small ? 5 : 9, phase = rnd() * 99;
  return {
    hw: width / 2 + 16, hh: -mid + 14, style: 'rim',
    shape(u, v, t, out) {
      v += mid;
      let d = 1e9, arc = 0;
      for (let i = 0; i < lobes.length; i++) {
        const l = lobes[i], dx = u - l[0], dy = v - l[1], len = Math.hypot(dx, dy) || 1, e = len - l[2];
        d = smin(d, e, k);
        // The edge of this heap where it faces the light.
        const lit = -(dx * 0.5 + dy * 0.87) / len;
        if (lit > 0.35 && e > -2.6 && e < 0.4) arc = Math.max(arc, (lit - 0.35) * 1.5);
      }
      const rise = clamp(-v / 12, 0.15, 1);  // the base stays level
      d += (noise(u * 0.034 + t * 0.03 + phase, v * 0.05 - t * 0.012) - 0.5) * (small ? 5 : 9) * rise;
      d = -smin(-d, -v, 5);                  // cut flat underneath
      out[1] = d < (small ? -5 : -8) ? arc : 0;
      return d;
    },
  };
}

// Cloudlets on the iris lattice.
function altocumulus(rnd, lattice) {
  const A = 150 + 130 * rnd(), B = 42 + 26 * rnd(), flat = 0.55, spacing = 40 + 12 * rnd();
  const red = reduce(lattice.u, lattice.v);
  const cell = Math.sqrt(Math.abs(red.u[0] * red.v[1] - red.u[1] * red.v[0]) * 2 / Math.sqrt(3));
  const s = spacing / cell;
  const solve = makeCvp(red.u.map((x) => x * s), red.v.map((x) => x * s));
  const q = new Float64Array(6), phase = rnd() * 99;
  return {
    hw: A + 10, hh: B + 8, style: 'rim', thin: true,
    shape(u, v, t, out) {
      const y = v / flat;
      solve(u, y, q);
      // The cloudlet this sample belongs to, and how big that one is.
      const px = u - q[2], py = (y - q[3]) * flat;
      const env = 1 - (px / A) ** 2 - (py / B) ** 2;
      out[1] = 0;
      if (env <= 0.05) return 9;
      const r = spacing * (0.2 + 0.25 * Math.sqrt(env)) * (0.8 + 0.4 * noise(px * 0.37 + phase, py * 0.37 + t * 0.02));
      return (q[0] - r) * 0.8;
    },
  };
}

// Strands of ice, combed along a parabola with a hook at the leading end.
function cirrus(rnd) {
  const L = 190 + 150 * rnd(), H = 24 + 16 * rnd(), curl = rnd() < 0.5 ? -1 : 1, phase = rnd() * 99;
  return {
    hw: L, hh: H * 2.1, style: 'fill',
    shape(u, v, t) {
      const s = u / L;
      const w = v + curl * H * (0.7 * (s * s - 0.35) + 0.8 * smooth(0.4, 1, s) ** 2);
      const env = (1 - s * s) * Math.exp(-2.2 * (w / H) ** 2);
      if (env < 0.04) return 0;
      const strand = Math.sin(w * 0.8 + 2.4 * noise(u / 150 + phase, w / 48) + phase);
      const gaps = noise(u / 120 + phase + t * 0.01, w / 9 + phase);
      return 0.4 * smooth(0.25, 0.9, strand) * smooth(0.3, 0.5, gaps) * Math.sqrt(env);
    },
  };
}

// A thin sheet in level layers.
function stratus(rnd) {
  const L = 230 + 170 * rnd(), H = 15 + 9 * rnd(), phase = rnd() * 99;
  return {
    hw: L, hh: H * 1.6, style: 'fill',
    shape(u, v, t) {
      const s = u / L;
      const env = (1 - s * s * s * s) * Math.exp(-1.6 * (v / H) ** 2);
      if (env < 0.05) return 0;
      const body = smooth(0.36, 0.6, noise(u / 70 + phase + t * 0.012, v / 6 + phase));
      const layers = smooth(0.1, 0.8, Math.sin(v * 0.78 + 2.5 * noise(u / 170 + phase, 7)));
      return 0.36 * env * body * layers;
    },
  };
}

/** Build one cloud of the given kind. `lattice` is { u, v } from the eye. */
export function makeCloud(kind, seed, lattice) {
  const rnd = mulberry32(seed);
  const made = kind === 'cumulus' ? cumulus(rnd, false) : kind === 'humilis' ? cumulus(rnd, true)
    : kind === 'altocumulus' ? altocumulus(rnd, lattice) : kind === 'cirrus' ? cirrus(rnd) : stratus(rnd);
  return { kind, ...KINDS[kind], ...made, tone: kind === 'cumulus' ? TONE.CLOUD : TONE.MIST };
}

/** What is in the sky for a given day number: a list of kinds, nearest-first by importance. */
export function forecast(day) {
  const rnd = mulberry32(day * 2654435761 >>> 0);
  const skies = [
    { cumulus: 3, humilis: 3, cirrus: 2 },                 // fair
    { cumulus: 2, altocumulus: 2, humilis: 2, cirrus: 1 }, // mackerel
    { cumulus: 2, cirrus: 4, humilis: 1 },                 // high and thin
    { cumulus: 2, stratus: 3, humilis: 2 },                // layered
    { cumulus: 3, altocumulus: 1, stratus: 1, cirrus: 2, humilis: 2 },
  ];
  const mix = { ...skies[(rnd() * skies.length) | 0] };
  for (const k of Object.keys(mix)) if (k !== 'cumulus' && rnd() < 0.3) mix[k] += rnd() < 0.5 ? 1 : -1;
  // Deal them out in turn so that a short list still has some of each.
  const list = [];
  for (let round = 0; round < 6; round++) for (const k of Object.keys(mix)) if (mix[k] > round) list.push(k);
  return list;
}

/** "3 cumulus clouds, 2 small cumulus and a streak of cirrus" */
export function describe(kinds) {
  const parts = Object.keys(KINDS).map((k) => [k, kinds.filter((x) => x === k).length]).filter(([, n]) => n)
    .map(([k, n]) => (n === 1 ? `one ${KINDS[k].name[0]}` : `${n} ${KINDS[k].name[1]}`));
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] || 'nothing at all';
}

/**
 * Paint clouds into a Field, farthest first. Each is { x, y, angle, scale,
 * fade } plus what makeCloud returned; (x, y) is its centre in px, and fade
 * runs from 0 (evaporated) to 1.
 */
export function paint(field, clouds, t) {
  const { cols, rows, cw, ch, lum, tone } = field;
  const out = [0, 0], d = new Float64Array(SUB), arcs = new Float64Array(SUB);
  for (const c of [...clouds].sort((p, q) => p.depth - q.depth)) {
    if (!c.scale || c.fade < 0.04) continue;
    const k = c.scale, fade = c.fade, ca = Math.cos(c.angle), sa = Math.sin(c.angle);
    const ex = (Math.abs(ca) * c.hw + Math.abs(sa) * c.hh) * k, ey = (Math.abs(sa) * c.hw + Math.abs(ca) * c.hh) * k;
    const c0 = Math.max(0, Math.floor((c.x - ex) / cw)), c1 = Math.min(cols - 1, Math.ceil((c.x + ex) / cw));
    const r0 = Math.max(0, Math.floor((c.y - ey) / ch)), r1 = Math.min(rows - 1, Math.ceil((c.y + ey) / ch));
    const band = (c.thin ? 0.55 : 0.95) * cw, tau = 0.45 * cw, time = t * (0.5 + c.depth);
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const o = (row * cols + col) * SUB;
        if (c.style === 'fill') {
          let any = false;
          for (let i = 0; i < SUB; i++) {
            const dx = (col + SX[i & 1]) * cw - c.x, dy = (row + SY[i >> 1]) * ch - c.y;
            const v = fade * c.shape((dx * ca + dy * sa) / k, (-dx * sa + dy * ca) / k, time, out);
            if (v > 0.04) { any = true; if (v > lum[o + i]) lum[o + i] = v; }
          }
          if (any && !tone[row * cols + col]) tone[row * cols + col] = c.tone;
          continue;
        }
        let lo = 1e9;
        for (let i = 0; i < SUB; i++) {
          const dx = (col + SX[i & 1]) * cw - c.x, dy = (row + SY[i >> 1]) * ch - c.y;
          d[i] = c.shape((dx * ca + dy * sa) / k, (-dx * sa + dy * ca) / k, time, out) * k;
          arcs[i] = out[1];
          if (d[i] < lo) lo = d[i];
        }
        if (lo > 3) continue;
        // Light from the upper left: rims that face it are brighter.
        let nx = (d[1] + d[3] + d[5] - d[0] - d[2] - d[4]) / (1.5 * cw), ny = (d[4] + d[5] - d[0] - d[1]) / (1.33 * ch);
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl; ny /= nl;
        const light = fade * (0.6 + 0.4 * clamp(-(nx * 0.45 + ny * 0.89) * 1.2 + 0.3, 0, 1));
        let inside = false;
        for (let i = 0; i < SUB; i++) {
          if (d[i] < 0) {
            const e = d[i] + band;
            lum[o + i] = Math.max(e > 0 ? light : light * Math.exp(e / tau), 0.5 * fade * arcs[i]) + (1 - fade) * lum[o + i];
            inside = true;
          } else if (d[i] < 3) lum[o + i] *= 1 - fade * (1 - d[i] / 3);
        }
        if (inside) tone[row * cols + col] = c.tone;
      }
    }
  }
}
