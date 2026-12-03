// ML-KEM-768 (FIPS 203), from the standard, in one file.
//
// The module lattice has rank 3 over Z_3329[x]/(x^256 + 1). Everything below
// is the textbook construction: sample a matrix from a seed, hide a secret
// behind small errors, compress, and wrap it in the Fujisaki-Okamoto
// transform so that tampered ciphertexts decapsulate to noise.
//
// It interoperates with OpenSSL 3.5 in both directions (see tools/selftest.mjs).
// It is not constant-time, because it is JavaScript, and it has not been
// audited. The keys this page makes with it guard nothing.

import { sha3_256, sha3_512, shake128, shake256, concat } from './keccak.js';

const N = 256, Q = 3329, K = 3;
const ETA1 = 2, ETA2 = 2, DU = 10, DV = 4;

export const PUBLIC_KEY_BYTES = 384 * K + 32;   // 1184
export const CIPHERTEXT_BYTES = 32 * (DU * K + DV); // 1088
export const SEED_BYTES = 64;

// zeta = 17 is a primitive 256th root of unity mod q.
const ZETAS = new Uint16Array(128);
const GAMMAS = new Uint16Array(128);
{
  const pow = (b, e) => { let r = 1; for (; e > 0; e--) r = (r * b) % Q; return r; };
  const brv7 = (i) => { let r = 0; for (let b = 0; b < 7; b++) r |= ((i >> b) & 1) << (6 - b); return r; };
  for (let i = 0; i < 128; i++) {
    ZETAS[i] = pow(17, brv7(i));
    GAMMAS[i] = pow(17, 2 * brv7(i) + 1);
  }
}

function ntt(f) {
  let k = 1;
  for (let len = 128; len >= 2; len >>= 1) {
    for (let start = 0; start < N; start += 2 * len) {
      const z = ZETAS[k++];
      for (let j = start; j < start + len; j++) {
        const t = (z * f[j + len]) % Q;
        f[j + len] = (f[j] - t + Q) % Q;
        f[j] = (f[j] + t) % Q;
      }
    }
  }
  return f;
}

function invNtt(f) {
  let k = 127;
  for (let len = 2; len <= 128; len <<= 1) {
    for (let start = 0; start < N; start += 2 * len) {
      const z = ZETAS[k--];
      for (let j = start; j < start + len; j++) {
        const t = f[j];
        f[j] = (t + f[j + len]) % Q;
        f[j + len] = (z * (f[j + len] - t + Q)) % Q;
      }
    }
  }
  for (let i = 0; i < N; i++) f[i] = (f[i] * 3303) % Q; // 3303 = 128^-1
  return f;
}

// Product in the NTT domain: 128 independent multiplications of linear
// polynomials modulo (x^2 - gamma_i).
function mulAcc(acc, a, b) {
  for (let i = 0; i < 128; i++) {
    const a0 = a[2 * i], a1 = a[2 * i + 1], b0 = b[2 * i], b1 = b[2 * i + 1];
    acc[2 * i] = (acc[2 * i] + a0 * b0 + ((a1 * b1) % Q) * GAMMAS[i]) % Q;
    acc[2 * i + 1] = (acc[2 * i + 1] + a0 * b1 + a1 * b0) % Q;
  }
}

const poly = () => new Uint16Array(N);
const add = (a, b) => { for (let i = 0; i < N; i++) a[i] = (a[i] + b[i]) % Q; return a; };

// Rejection-sample a uniform polynomial (already in the NTT domain).
function sampleNtt(rho, j, i) {
  const xof = shake128(concat(rho, Uint8Array.of(j, i)));
  const a = poly();
  for (let n = 0; n < N;) {
    const b = xof.squeeze(168);
    for (let p = 0; p + 3 <= b.length && n < N; p += 3) {
      const d1 = b[p] | ((b[p + 1] & 15) << 8);
      const d2 = (b[p + 1] >> 4) | (b[p + 2] << 4);
      if (d1 < Q) a[n++] = d1;
      if (d2 < Q && n < N) a[n++] = d2;
    }
  }
  return a;
}

// Centered binomial noise with eta = 2: each coefficient is (a + b) - (c + d)
// for four fresh bits. This is the "error" in learning with errors.
function sampleCbd2(seed, nonce) {
  const b = shake256(concat(seed, Uint8Array.of(nonce))).squeeze(128);
  const f = poly();
  for (let i = 0; i < 128; i++) {
    const lo = b[i] & 15, hi = b[i] >> 4;
    f[2 * i] = ((lo & 1) + ((lo >> 1) & 1) - ((lo >> 2) & 1) - (lo >> 3) + Q) % Q;
    f[2 * i + 1] = ((hi & 1) + ((hi >> 1) & 1) - ((hi >> 2) & 1) - (hi >> 3) + Q) % Q;
  }
  return f;
}

const compress = (x, d) => (((x << d) + 1664) / Q | 0) & ((1 << d) - 1);
const decompress = (y, d) => (y * Q + (1 << (d - 1))) >> d;

function byteEncode(f, d, out, off) {
  let acc = 0, bits = 0;
  for (let i = 0; i < N; i++) {
    acc |= f[i] << bits; bits += d;
    while (bits >= 8) { out[off++] = acc & 0xff; acc >>>= 8; bits -= 8; }
  }
  return off;
}

function byteDecode(bytes, off, d) {
  const f = poly(), mask = (1 << d) - 1;
  let acc = 0, bits = 0;
  for (let i = 0; i < N; i++) {
    while (bits < d) { acc |= bytes[off++] << bits; bits += 8; }
    f[i] = acc & mask; acc >>>= d; bits -= d;
  }
  return f;
}

function expandMatrix(rho) {
  const A = [];
  for (let i = 0; i < K; i++) { A.push([]); for (let j = 0; j < K; j++) A[i].push(sampleNtt(rho, j, i)); }
  return A;
}

function pkeKeygen(d) {
  const g = sha3_512(concat(d, Uint8Array.of(K)));
  const rho = g.subarray(0, 32), sigma = g.subarray(32);
  const A = expandMatrix(rho);
  const s = [], e = [];
  for (let i = 0; i < K; i++) s.push(ntt(sampleCbd2(sigma, i)));
  for (let i = 0; i < K; i++) e.push(ntt(sampleCbd2(sigma, K + i)));
  const ek = new Uint8Array(PUBLIC_KEY_BYTES), dk = new Uint8Array(384 * K);
  for (let i = 0; i < K; i++) {
    const t = e[i];
    for (let j = 0; j < K; j++) mulAcc(t, A[i][j], s[j]);
    byteEncode(t, 12, ek, 384 * i);
    byteEncode(s[i], 12, dk, 384 * i);
  }
  ek.set(rho, 384 * K);
  return { ek, dk };
}

function pkeEncrypt(ek, m, r) {
  const t = [];
  for (let i = 0; i < K; i++) t.push(byteDecode(ek, 384 * i, 12));
  const A = expandMatrix(ek.subarray(384 * K));
  const y = [], e1 = [];
  for (let i = 0; i < K; i++) y.push(ntt(sampleCbd2(r, i)));
  for (let i = 0; i < K; i++) e1.push(sampleCbd2(r, K + i));
  const e2 = sampleCbd2(r, 2 * K);
  const c = new Uint8Array(CIPHERTEXT_BYTES);
  let off = 0;
  for (let i = 0; i < K; i++) {
    const u = poly();
    for (let j = 0; j < K; j++) mulAcc(u, A[j][i], y[j]);
    add(invNtt(u), e1[i]);
    for (let n = 0; n < N; n++) u[n] = compress(u[n], DU);
    off = byteEncode(u, DU, c, off);
  }
  const v = poly();
  for (let j = 0; j < K; j++) mulAcc(v, t[j], y[j]);
  add(invNtt(v), e2);
  const mu = byteDecode(m, 0, 1);
  for (let n = 0; n < N; n++) v[n] = compress((v[n] + mu[n] * 1665) % Q, DV);
  byteEncode(v, DV, c, off);
  return c;
}

function pkeDecrypt(dk, c) {
  const w = poly();
  for (let i = 0; i < K; i++) {
    const u = byteDecode(c, 32 * DU * i, DU);
    for (let n = 0; n < N; n++) u[n] = decompress(u[n], DU);
    mulAcc(w, byteDecode(dk, 384 * i, 12), ntt(u));
  }
  invNtt(w);
  const v = byteDecode(c, 32 * DU * K, DV);
  const m = new Uint8Array(32);
  for (let n = 0; n < N; n++) {
    const x = (decompress(v[n], DV) - w[n] + Q) % Q;
    m[n >> 3] |= compress(x, 1) << (n & 7);
  }
  return m;
}

/** Deterministic key generation from a 64-byte seed (d || z). */
export function keygen(seed) {
  if (seed.length !== SEED_BYTES) throw new Error('seed must be 64 bytes');
  const { ek, dk } = pkeKeygen(seed.subarray(0, 32));
  return { publicKey: ek, secretKey: concat(dk, ek, sha3_256(ek), seed.subarray(32)) };
}

/** The modulus check from FIPS 203 section 7.2: every coefficient is reduced. */
export function validPublicKey(ek) {
  if (ek.length !== PUBLIC_KEY_BYTES) return false;
  for (let i = 0; i < K; i++) {
    const t = byteDecode(ek, 384 * i, 12);
    for (let n = 0; n < N; n++) if (t[n] >= Q) return false;
  }
  return true;
}

/** Encapsulate to a public key. `m` is 32 bytes of fresh randomness. */
export function encapsulate(ek, m) {
  if (!validPublicKey(ek)) throw new Error('not an ML-KEM-768 public key');
  if (m.length !== 32) throw new Error('m must be 32 bytes');
  const g = sha3_512(concat(m, sha3_256(ek)));
  return { sharedSecret: g.slice(0, 32), ciphertext: pkeEncrypt(ek, m, g.subarray(32)) };
}

/** Decapsulate, with implicit rejection. */
export function decapsulate(secretKey, c) {
  if (c.length !== CIPHERTEXT_BYTES) throw new Error('ciphertext must be 1088 bytes');
  const dk = secretKey.subarray(0, 384 * K);
  const ek = secretKey.subarray(384 * K, 768 * K + 32);
  const h = secretKey.subarray(768 * K + 32, 768 * K + 64);
  const z = secretKey.subarray(768 * K + 64);
  const m = pkeDecrypt(dk, c);
  const g = sha3_512(concat(m, h));
  const c2 = pkeEncrypt(ek, m, g.subarray(32));
  let diff = 0;
  for (let i = 0; i < c.length; i++) diff |= c[i] ^ c2[i];
  return diff === 0 ? g.slice(0, 32) : shake256(concat(z, c)).squeeze(32);
}
