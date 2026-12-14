import { smooth } from './storage';

// Coordinate hashing describes one fixed Rift lithology. It never advances the world's PRNG.
export function hash(x: number, y: number) {
  let v = Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x54a28ea9);
  v = Math.imul(v ^ (v >>> 16), 0x7feb352d);
  v = Math.imul(v ^ (v >>> 15), 0x846ca68b);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}

export function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y);
  const a = x - i, b = y - j;
  const u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  return (hash(i, j) * (1-u) + hash(i+1, j) * u) * (1-v)
       + (hash(i, j+1) * (1-u) + hash(i+1, j+1) * u) * v;
}

// The youngest seam opens on the cut face. Its winding centerline is shared
// between chemical deposition, locomotion, the floor and the cutaway wall.
export function seamX(y: number) {
  return 36 + y * 0.64 + 3.7 * (noise(y * 0.145, 9.8) - 0.5)
    + 1.4 * (noise(y * 0.39, 7.8) - 0.5);
}
export function seamWidth(y: number) {
  return (1.2 + 1.5 * noise(y * 0.24, 7)) * (1 - smooth(14, 26, y));
}
export function trenchY(x: number) {
  return 32.5 + 0.14 * (x-60) + 6.5 * (noise(x * 0.075, 4.4)-0.5)
    + 1.9 * (noise(x * 0.31, 6.1)-0.5);
}

export function riftHeight(x: number, y: number) {
  const warp = noise(x * 0.1, y * 0.1);
  const rough = noise(x * 0.31, y * 0.31);
  const mid = noise(x * 0.055, y * 0.055);
  const base = 3.6 * noise(5.5 + x * 0.028, y * 0.028) + 2.4 * mid + 1.05 * warp;
  const raised = 0.9 * smooth(0.42, 0.54, mid) + 1.2 * smooth(0.56, 0.64, warp * 0.26 + mid * 0.74);
  const ridge = y - x * 0.31 - 49 + 8 * mid + 2.1 * rough;
  const fault = y - trenchY(x);
  const gap = Math.abs(fault) / (1 + 1.6 * noise(x * 0.068, y * 0.045));
  // Two low saddles across the scarp are traversable by small crawlers.
  const saddle = smooth(1.5,7,Math.min(Math.abs(x-51),Math.abs(x-89)));
  const chasm = ((1 - smooth(0.47, 1.34, gap)) * (4.5 + 2 * warp) + (1 - smooth(0, 3.1, gap)))
    * (0.19+0.81*saddle);
  const horst = 2.1 * smooth(-1.4, 0.4, ridge) + 1.7 * smooth(5.7, 7.5, ridge)
    - 3.5 * (1 - smooth(0.4, 1.45, Math.abs(ridge + 2.5)));
  const central = Math.exp(-((x-58)**2 + (y-57)**2) * 0.0014);
  const seam = (1 - smooth(0.2, 1.3, Math.abs(x - seamX(y)) / Math.max(0.01, seamWidth(y))))
    * (1 - smooth(21, 26, y));
  return base*0.72 + raised*0.85 + horst + central * 3.7 - 3.45 - chasm - seam * 5.8 + 0.42 * rough;
}
