// Clouds.
//
// Each cloud is a signed distance field: a rounded box around its text,
// joined to a handful of circles with a smooth minimum, then pushed around
// by drifting noise. Clouds that touch merge, because their fields do.
// Only the rim is drawn; the inside is kept clear for words, and whatever
// is behind a cloud is hidden by it. No cloud may enter the circle it is
// told to keep out of, which is where the eye is.

import { SUB, SX, SY } from './ascii.js';
import { TONE } from './eye.js';
import { mulberry32 } from './seed.js';

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

function hash2(ix, iy) {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export function noise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

const smin = (a, b, k) => {
  const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
};

/** Where the puffs sit, as fractions of the cloud's box. Fixed per cloud. */
export function makePuffs(seed) {
  const rnd = mulberry32(seed);
  const puffs = [];
  const n = 3 + (rnd() < 0.5 ? 1 : 0);
  for (let k = 0; k < n; k++) {
    const fx = (k + 0.5 + (rnd() - 0.5) * 0.4) / n;
    puffs.push({ fx: 0.08 + 0.84 * fx, fy: 0, lift: 0.3 + rnd() * 0.25, r: (0.78 + rnd() * 0.3) * (0.82 + 0.34 * Math.sin(Math.PI * fx)) });
  }
  puffs.push({ fx: 0.03, fy: 0.5 + rnd() * 0.2, lift: 0, r: 0.6 + rnd() * 0.25 });
  puffs.push({ fx: 0.97, fy: 0.45 + rnd() * 0.25, lift: 0, r: 0.6 + rnd() * 0.25 });
  puffs.push({ fx: 0.3 + rnd() * 0.4, fy: 1, lift: -0.35, r: 0.5 + rnd() * 0.15 });
  return puffs;
}

export class Clouds {
  constructor() {
    this.bodies = [];        // { x, y, w, h, puffs } in px, where (x, y, w, h) is the text box; or a bare puff { cx, cy, r }
    this.pointer = null;     // { x, y } or null
    this.compact = false;    // thinner vapour, for narrow screens
    this.keepOut = null;     // { x, y, r } or null
    this.tone = TONE.CLOUD;
    this.gain = 1;
    this._sd = new Float32Array(0);
  }

  render(field, t) {
    const { cols, rows, cw, ch, lum, tone } = field;
    const gw = cols + 1, gh = rows + 1;
    if (this._sd.length !== gw * gh) this._sd = new Float32Array(gw * gh);
    const sd = this._sd;
    sd.fill(1e6);

    for (const body of this.bodies) {
      if (body.puffs === undefined) {
        const { cx, cy, r } = body;
        if (r < 1.5) continue;
        const c0 = Math.max(0, Math.floor((cx - r - 30) / cw)), c1 = Math.min(cols, Math.ceil((cx + r + 30) / cw));
        const r0 = Math.max(0, Math.floor((cy - r - 30) / ch)), r1 = Math.min(rows, Math.ceil((cy + r + 30) / ch));
        for (let gy = r0; gy <= r1; gy++) {
          for (let gx = c0; gx <= c1; gx++) {
            const g = gy * gw + gx, d = Math.hypot(gx * cw - cx, gy * ch - cy) - r;
            sd[g] = sd[g] > 1e5 ? d : smin(sd[g], d, 6);
          }
        }
        continue;
      }
      if (body.w < 2 || body.h < 2) continue;
      const padX = this.compact ? 24 : 20 + 0.04 * body.w, padY = 13 + 0.05 * body.h;
      const X = body.x - padX, Y = body.y - padY, W = body.w + 2 * padX, H = body.h + 2 * padY;
      const rb = Math.min(this.compact ? 17 : 44, 9 + 0.15 * Math.min(W, H));
      const rad = Math.min(H / 2, rb * 1.2);
      const hx = W / 2 - rad, hy = H / 2 - rad, mx = X + W / 2, my = Y + H / 2;
      const circles = body.puffs.map((p) => [X + p.fx * W, Y + p.fy * H + p.lift * rb, p.r * rb]);
      const reach = rb * 2.6 + 24;
      const c0 = Math.max(0, Math.floor((X - reach) / cw)), c1 = Math.min(cols, Math.ceil((X + W + reach) / cw));
      const r0 = Math.max(0, Math.floor((Y - reach) / ch)), r1 = Math.min(rows, Math.ceil((Y + H + reach) / ch));
      const k = 0.5 * rb;
      for (let gy = r0; gy <= r1; gy++) {
        const y = gy * ch;
        for (let gx = c0; gx <= c1; gx++) {
          const x = gx * cw;
          const qx = Math.abs(x - mx) - hx, qy = Math.abs(y - my) - hy;
          let d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
          for (let i = 0; i < circles.length; i++) {
            const c = circles[i];
            d = smin(d, Math.hypot(x - c[0], y - c[1]) - c[2], k);
          }
          const g = gy * gw + gx;
          sd[g] = sd[g] > 1e5 ? d : smin(sd[g], d, 14);
        }
      }
    }

    // Turbulence, and a dent where the pointer presses on the vapour.
    const ptr = this.pointer, keep = this.keepOut;
    for (let gy = 0; gy < gh; gy++) {
      const y = gy * ch;
      for (let gx = 0; gx < gw; gx++) {
        const g = gy * gw + gx;
        if (sd[g] > 40) continue;
        const x = gx * cw;
        const n = noise(x * 0.013 + t * 0.04, y * 0.019 - t * 0.011) * 0.65
                + noise(x * 0.037 - t * 0.027, y * 0.05 + t * 0.019) * 0.35;
        let d = sd[g] + (n - 0.5) * 10;
        if (ptr) {
          const dx = x - ptr.x, dy = y - ptr.y;
          d += 15 * Math.exp(-(dx * dx + dy * dy) / 3600);
        }
        if (keep) d = Math.max(d, keep.r - Math.hypot(x - keep.x, y - keep.y));
        sd[g] = d;
      }
    }

    const band = 1.0 * cw, tau = 0.45 * cw;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const g = row * gw + col;
        const s00 = sd[g], s10 = sd[g + 1], s01 = sd[g + gw], s11 = sd[g + gw + 1];
        const lo = Math.min(s00, s10, s01, s11);
        if (lo > 3) continue;
        const cell = row * cols + col, o = cell * SUB;
        if (Math.max(s00, s10, s01, s11) < -(band + 4 * tau)) {
          for (let k = 0; k < SUB; k++) lum[o + k] = 0;
          tone[cell] = this.tone;
          continue;
        }
        // Light from the upper left: rims that face it are brighter.
        let nx = (s10 + s11 - s00 - s01) / cw, ny = (s01 + s11 - s00 - s10) / ch;
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl; ny /= nl;
        const light = this.gain * (0.62 + 0.38 * clamp(-(nx * 0.45 + ny * 0.89) * 1.2 + 0.3, 0, 1));
        let inside = false;
        for (let k = 0; k < SUB; k++) {
          const fx = SX[k & 1], fy = SY[k >> 1];
          const d = s00 + (s10 - s00) * fx + (s01 - s00) * fy + (s00 - s10 - s01 + s11) * fx * fy;
          if (d < 0) {
            const e = d + band;
            lum[o + k] = e > 0 ? light : light * Math.exp(e / tau);
            inside = true;
          }
          else if (d < 3) lum[o + k] *= d / 3;
        }
        if (inside) tone[cell] = this.tone;
      }
    }
  }
}
