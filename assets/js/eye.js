// The eye.
//
// It is a real ball, slightly flattened, lit from the upper left. The iris
// and pupil are painted on it, and looking somewhere means rotating it. The
// rotation is the shortest one that gets there (no twist about the line of
// sight), which is what human eyes do and is called Listing's law.
//
// The iris is a lattice in log-polar coordinates, so that it wraps cleanly
// around the pupil and its cells grow outward the way seeds do on a
// sunflower. When the pupil dilates the tissue is compressed radially, the
// lattice deforms with it, and its shortest basis changes: the same lattice,
// seen through a different pair of spirals.
//
// It has two lids, which are invisible until they are used. Each is the
// part of the ball on one side of a great circle through the corners of
// the eye, and closing one means tilting that circle.

import { reduce, makeCvp } from './lattice.js';
import { TURN } from './seed.js';
import { SUB, SX, SY } from './ascii.js';

export const TONE = { NONE: 0, BODY: 1, IRIS: 2, BRIGHT: 3, CLOUD: 4, FAINT: 5, INNER: 6, LID: 7, MIST: 8 };

const LX = -0.42, LY = -0.60, LZ = 0.68; // towards the light (unit length, near enough)
const TAU = Math.PI * 2;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// The short lattice vectors that can ever matter in a reduced basis (u, v),
// as integer combinations i*u + j*v.
const SHORT = [[1, 0], [0, 1], [1, 1], [1, -1]];

export class Eye {
  constructor() {
    this.cx = 0; this.cy = 0; this.R = 100;
    this.gaze = [0, 0, 1];
    this.dilation = 0;      // 0 at rest; positive is wider
    this.lid = 0;           // 0 open, 1 shut
    this.swell = 1;         // the ball breathes a little when it sleeps
    this.p = null;
    this.info = {};
    this._cvp = new Float64Array(6);
    this._tone = 0;
  }

  /** Per-frame constants: the gaze frame, the pupil, and the reduced basis. */
  prepare() {
    const p = this.p;
    const ai = p.irisAngle;
    const ap0 = ai * p.pupilRatio;
    const ap = clamp(ap0 * Math.exp(0.5 * this.dilation), 0.14 * ai, 0.95 * ai);
    const lambda = Math.log(ai / ap) / Math.log(ai / ap0);
    const squash = lambda / p.stretch;

    const [[x1, y1], [x2, y2]] = p.lattice.basis;
    const red = reduce([x1, y1 * squash], [x2, y2 * squash]);
    const det = Math.abs(red.u[0] * red.v[1] - red.u[1] * red.v[0]);
    const spacing = Math.sqrt(det * 2 / Math.sqrt(3));
    const step = p.lattice.rise * squash;

    // Weights for the stripe families of the short vectors. They depend only
    // on the lattice, not on which basis reduction happened to return, so
    // the pattern stays continuous while the basis flips underneath it.
    let total = 0;
    this._w = SHORT.map(([i, j]) => {
      const len = Math.hypot(i * red.u[0] + j * red.v[0], i * red.u[1] + j * red.v[1]);
      const w = smooth(1.5, 1.02, len / spacing);
      total += w;
      return w;
    });
    this._wTotal = total || 1;

    // Everything below happens in the ball's own frame, where it is round:
    // the screen turned by the tilt, then stretched back along one axis.
    const ct = Math.cos(p.tilt), st = Math.sin(p.tilt);
    const gx = this.gaze[0] * ct + this.gaze[1] * st, gy = -this.gaze[0] * st + this.gaze[1] * ct, gz = this.gaze[2];
    const k = 1 / (1 + gz);
    this._ct = ct; this._st = st;
    this._g = [gx, gy, gz];
    this._e1 = [1 - gx * gx * k, -gx * gy * k, -gx];
    this._e2 = [-gx * gy * k, 1 - gy * gy * k, -gy];

    this._ai = ai; this._ap = ap;
    this._ringAt = ap + (ai - ap) * p.ring;
    this._cosOuter = Math.cos(ai + p.limbus);
    this._solve = makeCvp(red.u, red.v);
    this._spacing = spacing;
    this._R = this.R * this.swell;
    this.aa = 1.6 / this._R;

    // The lids' edges are y = s * sqrt(1 - x^2): great circles through the
    // corners, seen from the front. Wide open they sit just past the rim.
    const shut = clamp(this.lid, 0, 1);
    this._lids = shut > 0.002;
    this._upper = -1.03 + 1.33 * shut;
    this._lower = 1.03 - 0.73 * shut;

    this.info = {
      steps: red.steps,
      u: red.u.map(Math.round), v: red.v.map(Math.round),
      spirals: [Math.abs(Math.round(red.u[1] / step)), Math.abs(Math.round(red.v[1] / step))],
      pupil: ap / ai,
      lambda,
    };
  }

  /** Luminance at (u, v), in eye radii from the centre of the eye. */
  shade(u, v) {
    const p = this.p, aa = this.aa, ct = this._ct, st = this._st;
    const x = u * ct + v * st, y = (-u * st + v * ct) / p.squash;
    const r2 = x * x + y * y;
    const sd = (Math.sqrt(r2) - 1) * p.squash;
    this._sd = sd;
    if (sd > aa) { this._tone = TONE.NONE; this._cover = 0; return 0; }
    const cover = this._cover = sd < -aa ? 1 : 0.5 - 0.5 * sd / aa;

    const z = Math.sqrt(Math.max(0, 1 - r2));
    const lit = Math.max(0, (x * ct - y * st) * LX + (x * st + y * ct) * LY + z * LZ);
    const rim = 1 - z;
    let L = 0.13 + 0.42 * lit + 0.5 * rim * rim * rim;
    let tone = TONE.BODY;

    let shadow = 1;
    if (this._lids) {
      // The lids close level with the page, however the ball leans.
      const xr = x * ct - y * st, yr = x * st + y * ct;
      const arc = Math.sqrt(Math.max(0, 1 - xr * xr));
      const e = Math.min(yr - this._upper * arc, this._lower * arc - yr); // below zero under a lid
      if (e < 0) {
        this._tone = TONE.LID;
        return (0.78 * L + 0.5 * smooth(-0.075, -0.02, e)) * cover;        // skin, and a brighter margin
      }
      shadow = 0.3 + 0.7 * smooth(0, 0.09, e);                             // what the lid casts on the ball
    }

    const g = this._g;
    const cosA = x * g[0] + y * g[1] + z * g[2];
    if (r2 < 1 && cosA > this._cosOuter) {
      const alpha = Math.acos(Math.min(1, cosA));
      const ai = this._ai, ap = this._ap;
      if (alpha >= ai) {
        // The limbus: a dark moat between the white and the iris.
        L *= smooth(ai, ai + p.limbus, alpha);
      } else {
        const e1 = this._e1, e2 = this._e2;
        const px = x * e1[0] + y * e1[1] + z * e1[2];
        const py = x * e2[0] + y * e2[1] + z * e2[2];
        // The pupil's own axes are the screen's, whatever the ball's tilt.
        const qx = (px * ct - py * st) / (p.pupil.a * Math.sin(ap));
        const qy = (px * st + py * ct) / (p.pupil.b * Math.sin(ap));
        const n = p.pupil.n;
        const m = n === 2 ? Math.hypot(qx, qy) : Math.pow(Math.pow(Math.abs(qx), n) + Math.pow(Math.abs(qy), n), 1 / n); // 1 on the pupil's edge
        const edge = 0.5 * aa / ap + 0.02;
        tone = alpha < this._ringAt ? TONE.INNER : TONE.IRIS;
        if (m < 1 - edge) {
          // Inside the pupil: darkness, and two catchlights that never leave it.
          const c1 = 1 - smooth(0.26, 0.34, Math.hypot(qx + 0.34, qy + 0.36));
          const c2 = 1 - smooth(0.09, 0.15, Math.hypot(qx - 0.36, qy - 0.34));
          L = Math.max(c1, 0.8 * c2) * smooth(1 - edge, 1 - edge - 0.12, m);
          if (L > 0.05) tone = TONE.BRIGHT;
        } else {
          const theta = Math.atan2(py, px);
          const a = (theta / TAU + 0.5) * TURN;
          const b = Math.log(ai / alpha) * TURN / TAU;
          const out = this._cvp;
          this._solve(a, b, out);
          const s = this._spacing;
          const wall = (out[1] - out[0]) / s, core = out[0] / s;
          let pat;
          switch (p.style) {
            case 0: // scales: bright cells with dark seams, each lit from its outer side
              pat = smooth(0.03, 0.17, wall) * (0.62 + 0.375 * clamp(0.5 - out[3] / s, 0, 1));
              break;
            case 1: // pits at the lattice points
              pat = 0.2 + 0.8 * smooth(0.15, 0.33, core);
              break;
            case 2: { // spiral bands: one family of stripes for each short vector
              const w = this._w, al = out[4], be = out[5];
              let acc = 0;
              for (let i = 0; i < 4; i++) {
                if (w[i] > 0) acc += w[i] * Math.cos(TAU * (SHORT[i][0] * be - SHORT[i][1] * al));
              }
              pat = smooth(-0.55, 0.45, acc / this._wTotal);
              break;
            }
            default: // a net: only the Voronoi walls are drawn, and a dot in each cell
              pat = Math.max(1 - smooth(0.05, 0.16, wall), 1 - smooth(0.08, 0.16, core)) * 0.95 + 0.05;
          }
          const fibre = 0.5 + 0.5 * Math.sin(theta * p.fibres + 2.4 * Math.sin(theta * 3 + p.phase) + b * (40 / TURN));
          pat *= 1 - p.fibreGain + p.fibreGain * fibre;
          pat *= 1 - 0.3 * smooth(0.72 * ai, ai, alpha);                     // shade towards the limbus
          pat = Math.max(pat, 0.85 * Math.exp(-(((m - 1.07) / 0.05) ** 2))); // the bright ruff of the pupil
          L = (0.2 + 0.8 * pat) * (0.74 + 0.36 * lit) * smooth(1 - edge, 1 + edge, m);
        }
      }
    }

    this._tone = tone;
    return L * shadow * cover;
  }

  /** Paint into a Field, over whatever is already there. */
  render(field) {
    this.prepare();
    const { cols, rows, cw, ch, lum, tone } = field;
    const { cx, cy } = this, R = this._R;
    const moat = 9 / R, reach = 1.03 * R + 10; // a little clear sky around the ball
    const c0 = Math.max(0, Math.floor((cx - reach) / cw)), c1 = Math.min(cols - 1, Math.ceil((cx + reach) / cw));
    const r0 = Math.max(0, Math.floor((cy - reach) / ch)), r1 = Math.min(rows - 1, Math.ceil((cy + reach) / ch));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const cell = row * cols + col;
        let best = 0;
        for (let k = 0; k < SUB; k++) {
          const u = ((col + SX[k & 1]) * cw - cx) / R, v = ((row + SY[k >> 1]) * ch - cy) / R;
          const L = this.shade(u, v), i = cell * SUB + k;
          // Whatever is behind the ball is hidden by it.
          if (this._cover > 0) lum[i] = L + lum[i] * (1 - this._cover);
          else if (lum[i] > 0) lum[i] *= smooth(this.aa, this.aa + moat, this._sd);
          // Highlights outrank the lids, which outrank the iris, which outranks the white.
          const t = this._tone, rank = t === TONE.BRIGHT ? 9 : t;
          if (rank > best) best = rank;
        }
        if (best) tone[cell] = best === 9 ? TONE.BRIGHT : best;
      }
    }
  }
}
