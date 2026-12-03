#!/usr/bin/env node
// Render the zeroth eye (seed 00) as plain text and write it into the comment
// at the top of index.html, for people who read the source before the page.
// Run it again after changing how eyes are derived or drawn.
//
//   node tools/stamp.mjs

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Field } from '../assets/js/ascii.js';
import { Eye } from '../assets/js/eye.js';
import { keypair, derive } from '../assets/js/seed.js';

const cw = 6, W = 52 * cw, H = 25 * 2 * cw;
const field = new Field(W / cw, H / (2 * cw), cw);
const eye = new Eye();
eye.p = derive(keypair(Uint8Array.of(0)).publicKey);
eye.R = 140; eye.cx = W / 2; eye.cy = H / 2;
eye.gaze = [0.28, -0.08, Math.sqrt(1 - 0.28 ** 2 - 0.08 ** 2)];
field.clear();
eye.render(field);
field.resolve();

const art = field.toString().replace(/^\n+|\n+$/g, '').replace(/--(?=[>!])/g, '~~').replace(/-$/gm, '~');
const note = [
  '',
  `  The zeroth eye: ${eye.p.name}, from seed 00.`,
  '',
  '  You are reading the source, so you get the picture before anyone else.',
  '  On every visit the page makes up an ML-KEM-768 key pair and draws the',
  '  eye out of SHAKE256(public key). Everything that does so is in',
  '  /assets/js, unminified and hand-written. Start with seed.js and eye.js.',
  '',
].join('\n');
const path = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'index.html');
const html = readFileSync(path, 'utf8');
// A function, because the art is full of dollar signs and replace() reads those as instructions.
const next = html.replace(/<!--EYE[\s\S]*?-->/, () => `<!--EYE\n\n${art}\n${note}\n-->`);
if (next === html && !/<!--EYE/.test(html)) throw new Error('no <!--EYE ... --> comment found in index.html');
writeFileSync(path, next);
console.log(art + '\n' + note);
