// xoshiro128** state is part of the checkpoint, including for seed zero.
export function seedState(seed: number) {
  const state = new Uint32Array(4);
  for (let i = 0; i < 4; i++) {
    seed = (seed + 0x9e3779b9) | 0;
    let s = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad);
    s = Math.imul(s ^ (s >>> 15), 0x735a2d97);
    state[i] = s ^ (s >>> 15);
  }
  return state;
}

export function nextUint(s: Uint32Array) {
  const x = Math.imul(s[1], 5);
  const result = Math.imul((x << 7) | (x >>> 25), 9);
  const t = s[1] << 9;
  s[2] ^= s[0];
  s[3] ^= s[1];
  s[1] ^= s[2];
  s[0] ^= s[3];
  s[2] ^= t;
  s[3] = (s[3] << 11) | (s[3] >>> 21);
  return result >>> 0;
}

// One pair of uniform words per deviate. No hidden cached spare to checkpoint.
export function gaussian(s: Uint32Array) {
  return Math.sqrt(-2 * Math.log(1-random(s))) * Math.cos(2*Math.PI*random(s));
}

export function random(s: Uint32Array) {
  return nextUint(s) / 4294967296;
}
