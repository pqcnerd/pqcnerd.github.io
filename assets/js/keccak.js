// Keccak-f[1600], SHA-3 and SHAKE (FIPS 202), written out by hand.
//
// Nothing here is imported. The 64-bit lanes are kept as pairs of 32-bit
// words because JavaScript has opinions about integers. The round constants
// are not typed in; they fall out of the degree-8 LFSR the standard defines
// them with, which is both shorter and harder to typo.

const PI = [];    // lane visited at step t of the rho/pi walk
const ROT = [];   // rotation applied at step t
const RC_LO = new Uint32Array(24);
const RC_HI = new Uint32Array(24);

for (let round = 0, R = 1, x = 1, y = 0; round < 24; round++) {
  [x, y] = [y, (2 * x + 3 * y) % 5];
  PI.push(5 * y + x);
  ROT.push((((round + 1) * (round + 2)) / 2) % 64);
  for (let j = 0; j < 7; j++) {
    R = ((R << 1) ^ ((R >> 7) * 0x71)) & 0xff;
    if (R & 2) {
      const bit = (1 << j) - 1; // 0, 1, 3, 7, 15, 31, 63
      if (bit < 32) RC_LO[round] ^= 1 << bit;
      else RC_HI[round] ^= 1 << (bit - 32);
    }
  }
}

const C = new Uint32Array(10);
const B = new Uint32Array(10);

/** The permutation. `s` is 25 lanes as 50 words, low word first. */
export function keccakF1600(s, rounds = 24) {
  for (let round = 24 - rounds; round < 24; round++) {
    // theta: every bit absorbs the parity of two nearby columns
    for (let x = 0; x < 10; x++) C[x] = s[x] ^ s[x + 10] ^ s[x + 20] ^ s[x + 30] ^ s[x + 40];
    for (let x = 0; x < 5; x++) {
      const a = ((x + 4) % 5) * 2, b = ((x + 1) % 5) * 2;
      const dl = C[a] ^ ((C[b] << 1) | (C[b + 1] >>> 31));
      const dh = C[a + 1] ^ ((C[b + 1] << 1) | (C[b] >>> 31));
      for (let y = 0; y < 50; y += 10) { s[y + 2 * x] ^= dl; s[y + 2 * x + 1] ^= dh; }
    }
    // rho and pi: rotate each lane and send it somewhere else
    let cl = s[2], ch = s[3];
    for (let t = 0; t < 24; t++) {
      const j = PI[t] * 2, r = ROT[t];
      const tl = s[j], th = s[j + 1];
      if (r < 32) {
        s[j] = (cl << r) | (ch >>> (32 - r));
        s[j + 1] = (ch << r) | (cl >>> (32 - r));
      } else if (r === 32) {
        s[j] = ch; s[j + 1] = cl;
      } else {
        s[j] = (ch << (r - 32)) | (cl >>> (64 - r));
        s[j + 1] = (cl << (r - 32)) | (ch >>> (64 - r));
      }
      cl = tl; ch = th;
    }
    // chi: the only nonlinear step; a five-cell automaton on each row
    for (let y = 0; y < 50; y += 10) {
      for (let x = 0; x < 10; x++) B[x] = s[y + x];
      for (let x = 0; x < 10; x++) s[y + x] = B[x] ^ (~B[(x + 2) % 10] & B[(x + 4) % 10]);
    }
    // iota: break the symmetry
    s[0] ^= RC_LO[round];
    s[1] ^= RC_HI[round];
  }
}

/** A sponge. Absorb bytes, then squeeze as many as you like. */
export class Sponge {
  constructor(rateBytes, suffix) {
    this.s = new Uint32Array(50);
    this.rate = rateBytes;
    this.suffix = suffix;
    this.pos = 0;
    this.squeezing = false;
  }
  absorb(bytes) {
    const { s, rate } = this;
    let pos = this.pos;
    for (let i = 0; i < bytes.length; i++) {
      s[pos >> 2] ^= bytes[i] << ((pos & 3) << 3);
      if (++pos === rate) { keccakF1600(s); pos = 0; }
    }
    this.pos = pos;
    return this;
  }
  squeeze(n) {
    const { s, rate } = this;
    if (!this.squeezing) {
      s[this.pos >> 2] ^= this.suffix << ((this.pos & 3) << 3);
      s[(rate - 1) >> 2] ^= 0x80 << (((rate - 1) & 3) << 3);
      keccakF1600(s);
      this.pos = 0;
      this.squeezing = true;
    }
    const out = new Uint8Array(n);
    let pos = this.pos;
    for (let i = 0; i < n; i++) {
      if (pos === rate) { keccakF1600(s); pos = 0; }
      out[i] = (s[pos >> 2] >>> ((pos & 3) << 3)) & 0xff;
      pos++;
    }
    this.pos = pos;
    return out;
  }
}

export const sha3_256 = (m) => new Sponge(136, 0x06).absorb(m).squeeze(32);
export const sha3_512 = (m) => new Sponge(72, 0x06).absorb(m).squeeze(64);
export const shake128 = (m) => new Sponge(168, 0x1f).absorb(m);
export const shake256 = (m) => new Sponge(136, 0x1f).absorb(m);

// Small conveniences used all over the site.
export const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (h) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
export const utf8 = (s) => new TextEncoder().encode(s);
export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
