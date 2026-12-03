// The character grid, and the choice of character.
//
// Every cell is sampled six times, on a 2x3 grid. The six luminances are a
// point in [0,1]^6, and so is every glyph (see glyphs.js). The cell becomes
// the glyph nearest to it, which means an edge running through a cell is
// drawn with a character whose ink is on the correct side of that edge.

import { SHAPES } from './glyphs.js';

export const SUB = 6;
export const SX = [0.25, 0.75];
export const SY = [1 / 6, 1 / 2, 5 / 6];

const LEVELS = 10;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
// Where a cell is evenly lit there is no shape to match, only a brightness,
// and for that there is a traditional answer: the ramp from donut.c.
const RAMP = Array.from(' .,-~:;=!*#$@', (c) => c.charCodeAt(0) - 32);
const lut = new Uint8Array(LEVELS ** SUB).fill(255);
// Letters and digits are left out on purpose. The picture is made only of
// punctuation; the alphabet is reserved for saying things.
const shapes = SHAPES.map((row, i) => (/[0-9A-Za-z]/.test(String.fromCharCode(32 + i)) ? null : row.map((x) => x / 255)));

function nearest(key) {
  let best = 0, bestD = Infinity;
  const q = [];
  for (let i = 0, k = key; i < SUB; i++, k = (k / LEVELS) | 0) q.push((k % LEVELS + 0.5) / LEVELS);
  for (let g = 0; g < shapes.length; g++) {
    const s = shapes[g];
    if (!s) continue;
    let d = 0;
    for (let i = 0; i < SUB; i++) { const e = s[i] - q[i]; d += e * e; }
    if (d < bestD) { bestD = d; best = g; }
  }
  return best;
}

export class Field {
  constructor(cols, rows, cw) {
    this.cols = cols; this.rows = rows;
    this.cw = cw; this.ch = cw * 2;
    this.lum = new Float32Array(cols * rows * SUB);
    this.tone = new Uint8Array(cols * rows);
    this.glyph = new Uint8Array(cols * rows);
  }
  clear() { this.lum.fill(0); this.tone.fill(0); }

  /** Turn the luminance samples into glyph indices (0 = space, i.e. ASCII 32). */
  resolve(sharpen = 1.5, dither = 0.07) {
    const { lum, glyph, tone, cols } = this;
    for (let c = 0, o = 0; c < glyph.length; c++, o += SUB) {
      let peak = Math.max(lum[o], lum[o + 1], lum[o + 2], lum[o + 3], lum[o + 4], lum[o + 5]);
      if (peak < 0.05) { glyph[c] = 0; continue; }
      // Ordered dither on the white of the eye (tone 1), one threshold
      // per cell, so that its shading arrives as a weave instead of in bands.
      const col = c % cols, row = (c / cols) | 0;
      const bias = tone[c] === 1 ? (BAYER[(row & 3) * 4 + (col & 3)] / 16 - 0.47) * dither : 0;
      const low = Math.min(lum[o], lum[o + 1], lum[o + 2], lum[o + 3], lum[o + 4], lum[o + 5]);
      if (peak - low < 0.14 * peak + 0.02) {
        const mean = (lum[o] + lum[o + 1] + lum[o + 2] + lum[o + 3] + lum[o + 4] + lum[o + 5]) / 6;
        glyph[c] = RAMP[Math.max(1, Math.min(RAMP.length - 1, ((mean + bias) * RAMP.length) | 0))];
        continue;
      }
      peak = Math.max(0.051, peak + bias);
      let key = 0;
      for (let i = SUB - 1; i >= 0; i--) {
        // Exaggerate differences inside the cell so that edges stay crisp.
        const v = Math.pow(Math.min(1, lum[o + i] / peak), sharpen) * Math.min(peak, 1);
        key = key * LEVELS + Math.min(LEVELS - 1, (v * LEVELS) | 0);
      }
      let g = lut[key];
      if (g === 255) g = lut[key] = nearest(key);
      glyph[c] = g;
    }
    return glyph;
  }

  /** Plain text, for terminals, tests and the comment at the top of the page. */
  toString() {
    const lines = [];
    for (let r = 0; r < this.rows; r++) {
      let line = '';
      for (let c = 0; c < this.cols; c++) line += String.fromCharCode(32 + this.glyph[r * this.cols + c]);
      lines.push(line.trimEnd());
    }
    return lines.join('\n');
  }
}
