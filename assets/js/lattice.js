// Two-dimensional lattices: the only dimension in which they are easy.
//
// A lattice is all integer combinations of some basis vectors. The same
// lattice has infinitely many bases; a few are short and nearly orthogonal,
// most are long and nearly parallel. Given a good basis, finding the lattice
// point closest to an arbitrary target is trivial. Given a bad one it is, in
// high dimension, hard enough to build cryptography on.
//
// The iris of the eye is a lattice wrapped around a cylinder. The digest
// hands the page a bad basis; the page reduces it, and then every sample in
// the iris solves a closest-vector problem to find out which cell it is in.

/**
 * Lagrange-Gauss reduction. Returns the two shortest independent vectors
 * of the lattice spanned by (a, b), and how many steps it took.
 */
export function reduce(a, b) {
  let [ax, ay] = a, [bx, by] = b, steps = 0;
  for (let guard = 0; guard < 256; guard++) {
    if (ax * ax + ay * ay > bx * bx + by * by) { [ax, ay, bx, by] = [bx, by, ax, ay]; }
    const mu = Math.round((ax * bx + ay * by) / (ax * ax + ay * ay));
    if (mu === 0) break;
    bx -= mu * ax; by -= mu * ay; steps++;
  }
  return { u: [ax, ay], v: [bx, by], steps };
}

/**
 * Closest-vector solver for a reduced basis (u, v). With a reduced basis the
 * answer is always among the nine candidates around Babai's rounding, so it
 * is enough to look at those. Writes into `out`:
 *   [0] distance to the closest lattice point
 *   [1] distance to the runner-up (their difference is zero on Voronoi walls)
 *   [2], [3] offset from the closest point to the target
 *   [4], [5] the target's fractional coordinates in the basis
 */
export function makeCvp(u, v) {
  const [ux, uy] = u, [vx, vy] = v;
  const det = ux * vy - uy * vx;
  const iux = vy / det, iuy = -vx / det, ivx = -uy / det, ivy = ux / det;
  return function cvp(x, y, out) {
    const a = x * iux + y * iuy, b = x * ivx + y * ivy;
    const a0 = Math.round(a), b0 = Math.round(b);
    let best = Infinity, second = Infinity, ox = 0, oy = 0;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const dx = x - (a0 + i) * ux - (b0 + j) * vx;
        const dy = y - (a0 + i) * uy - (b0 + j) * vy;
        const d = dx * dx + dy * dy;
        if (d < best) { second = best; best = d; ox = dx; oy = dy; }
        else if (d < second) second = d;
      }
    }
    out[0] = Math.sqrt(best); out[1] = Math.sqrt(second);
    out[2] = ox; out[3] = oy;
    out[4] = a - Math.floor(a); out[5] = b - Math.floor(b);
  };
}

/** Multiply a basis by a unimodular matrix described by a list of shears. */
export function scramble(a, b, shears) {
  let [ax, ay] = a, [bx, by] = b;
  shears.forEach((k, i) => {
    if (i & 1) { ax += k * bx; ay += k * by; } else { bx += k * ax; by += k * ay; }
  });
  return [[ax, ay], [bx, by]];
}
