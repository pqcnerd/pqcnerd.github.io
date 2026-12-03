#!/usr/bin/env node
// Render a frame to the terminal. The scene code has no DOM in it, so the
// same modules that run on the page run here.
//
//   node tools/preview.mjs [seed-hex] [--w 1440] [--h 900] [--cw 6]
//                          [--look x,y] [--dilate d] [--lid 0..1] [--clouds] [--eye-only]

import { Field } from '../assets/js/ascii.js';
import { Eye } from '../assets/js/eye.js';
import { Clouds, makePuffs } from '../assets/js/clouds.js';
import { keypair, derive, TINTS, STYLES, PUPILS } from '../assets/js/seed.js';
import { unhex } from '../assets/js/keccak.js';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
const flag = (name) => args.includes('--' + name);
const seed = args[0] && !args[0].startsWith('--') ? args[0] : '00';

const W = +opt('w', 1440), H = +opt('h', 900), cw = +opt('cw', 6);
const field = new Field(Math.floor(W / cw), Math.floor(H / (2 * cw)), cw);

const eye = new Eye();
eye.p = derive(keypair(unhex(seed)).publicKey);
for (const kv of (opt('set', '') || '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); eye.p[k] = +v; }
eye.R = +opt('r', Math.round(H * 0.3));
eye.cx = +opt('cx', 60 + eye.R); eye.cy = +opt('cy', H * 0.47);
const [lx, ly] = opt('look', '0,0').split(',').map(Number);
const g = [lx, ly, 1.7], gl = Math.hypot(...g);
eye.gaze = g.map((x) => x / gl);
eye.dilation = +opt('dilate', 0);
eye.lid = +opt('lid', 0);

field.clear();
eye.render(field);
if (flag('clouds')) {
  const clouds = new Clouds();
  clouds.bodies = [
    { x: 760, y: 110, w: 360, h: 190, puffs: makePuffs(1) },
    { x: 1150, y: 420, w: 190, h: 24, puffs: makePuffs(2) },
    { x: 700, y: 430, w: 230, h: 24, puffs: makePuffs(3) },
    { x: 380, y: 60, w: 120, h: 30, puffs: makePuffs(4) },
  ];
  clouds.render(field, +opt('t', 0));
}
field.resolve(+opt('sharpen', 1.5));
let text = field.toString();
if (flag('eye-only')) {
  const c1 = Math.ceil((eye.cx + eye.R * 1.1) / cw);
  text = text.split('\n').map((l) => l.slice(0, c1)).join('\n');
}
console.log(text);
const p = eye.p;
console.error(`\n${p.name}  iris: ${STYLES[p.style]}, ${TINTS[p.tint].name}/${TINTS[p.inner].name}  pupil: ${PUPILS[p.pupil.kind]}  squash ${p.squash.toFixed(2)}\n` +
  `lattice (${p.lattice.divergence}, ${p.lattice.rise})  reduced u=${eye.info.u} v=${eye.info.v} in ${eye.info.steps} steps  spirals ${eye.info.spirals}`);
