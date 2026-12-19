// A small seeded random number generator. Only integer and basic float
// arithmetic, so the same seed gives the same numbers on every Node version.

/** mulberry32: a fast 32-bit generator. Returns numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A standard normal draw by the Irwin-Hall method: the sum of 12 uniforms,
 * minus 6. Close enough to a bell curve for noise, with no exp, log or sqrt.
 */
export function normal(rand: () => number): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += rand();
  return sum - 6;
}
