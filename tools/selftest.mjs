#!/usr/bin/env node
// Checks the hand-written primitives against things that are not hand-written:
// node:crypto for Keccak, and the system OpenSSL (3.5+) for ML-KEM-768.
//
//   node tools/selftest.mjs

import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha3_256, sha3_512, shake128, shake256, hex } from '../assets/js/keccak.js';
import * as kem from '../assets/js/mlkem.js';

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
const eq = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

// --- Keccak against node:crypto, across block boundaries -------------------
for (const [name, mine, theirs] of [
  ['sha3-256', sha3_256, (m) => createHash('sha3-256').update(m).digest()],
  ['sha3-512', sha3_512, (m) => createHash('sha3-512').update(m).digest()],
  ['shake128', (m) => shake128(m).squeeze(400), (m) => createHash('shake128', { outputLength: 400 }).update(m).digest()],
  ['shake256', (m) => shake256(m).squeeze(400), (m) => createHash('shake256', { outputLength: 400 }).update(m).digest()],
]) {
  let ok = true;
  for (const len of [0, 1, 71, 72, 73, 135, 136, 137, 167, 168, 169, 1184, 5000]) {
    const m = randomBytes(len);
    ok &&= eq(mine(m), theirs(m));
  }
  check(`${name} matches node:crypto`, ok);
}
{
  const m = randomBytes(99), x = shake256(m);
  const pieces = Buffer.concat([x.squeeze(1), x.squeeze(135), x.squeeze(137), x.squeeze(300)]);
  check('shake256 squeezes incrementally', eq(pieces, createHash('shake256', { outputLength: 573 }).update(m).digest()));
}

// --- ML-KEM-768 ------------------------------------------------------------
{
  let ok = true;
  for (let i = 0; i < 20; i++) {
    const { publicKey, secretKey } = kem.keygen(randomBytes(64));
    const { sharedSecret, ciphertext } = kem.encapsulate(publicKey, randomBytes(32));
    ok &&= eq(kem.decapsulate(secretKey, ciphertext), sharedSecret);
    ciphertext[i * 7] ^= 1;
    ok &&= !eq(kem.decapsulate(secretKey, ciphertext), sharedSecret);
  }
  check('ml-kem-768 round trip, and tampering is rejected', ok);
}

const openssl = (...args) => execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
let haveOpenssl = true;
try { haveOpenssl = /ML-KEM-768/.test(openssl('list', '-kem-algorithms').toString()); } catch { haveOpenssl = false; }

if (!haveOpenssl) {
  console.log('skip openssl interop (needs OpenSSL 3.5 or newer)');
} else {
  const dir = mkdtempSync(join(tmpdir(), 'mlkem-'));
  const f = (n) => join(dir, n);
  try {
    // OpenSSL's key, our encapsulation.
    openssl('genpkey', '-algorithm', 'ML-KEM-768', '-out', f('sk.pem'));
    const spki = openssl('pkey', '-in', f('sk.pem'), '-pubout', '-outform', 'DER');
    const theirPk = new Uint8Array(spki.subarray(spki.length - kem.PUBLIC_KEY_BYTES));
    const enc = kem.encapsulate(theirPk, randomBytes(32));
    writeFileSync(f('ct.bin'), enc.ciphertext);
    openssl('pkeyutl', '-decap', '-inkey', f('sk.pem'), '-in', f('ct.bin'), '-secret', f('ss.bin'));
    check('openssl decapsulates what this code encapsulates', eq(readFileSync(f('ss.bin')), enc.sharedSecret));

    // Our key, OpenSSL's encapsulation.
    const mine = kem.keygen(randomBytes(64));
    const prefix = spki.subarray(0, spki.length - kem.PUBLIC_KEY_BYTES);
    writeFileSync(f('pk.der'), Buffer.concat([prefix, mine.publicKey]));
    openssl('pkeyutl', '-encap', '-pubin', '-keyform', 'DER', '-inkey', f('pk.der'), '-out', f('ct2.bin'), '-secret', f('ss2.bin'));
    check('this code decapsulates what openssl encapsulates',
      eq(kem.decapsulate(mine.secretKey, new Uint8Array(readFileSync(f('ct2.bin')))), readFileSync(f('ss2.bin'))));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall good');
process.exit(failed ? 1 : 0);
