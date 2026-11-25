// Shared deterministic motion math extracted from camera.mjs and Quick film.html.
// No browser, clock, animation scheduler or project state. Seed is caller-owned.

export const EASE = {
  linear: (k) => k, in: (k) => k * k * k, out: (k) => 1 - (1 - k) ** 3,
  inOut: (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2),
  inertia: (k) => 0.35 * k + 0.65 * k * k * (3 - 2 * k),     // keeps speed at both ends (moving at frame 0 and at the cut)
};

export const lerp = (a, b, e) => a + (b - a) * e;

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export function hash(i, seed) { const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); }
export function noise(x, seed) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i, seed) * (1 - u) + hash(i + 1, seed) * u; }

export function rng(salt, seed) {                         // seeded PRNG (mulberry32); call rng(salt) inside draw for a fresh, fixed stream
  let a = (seed * 2654435761 + salt * 974711) >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Speed ramp, slow motion, time-lapse, freeze frame: remap film time. keys = [[t, speed], ...]; speed is linear
// between keys (1 real time, 0.25 slow motion, 8 time-lapse, 0 freeze). Feed the result to the scene's animation.
export function retime(t, keys) {
  let acc = 0, pt = 0, ps = keys[0][1];
  for (const [kt, ks] of keys) {
    if (kt > pt) {
      if (t <= kt) { const s = ps + ((ks - ps) * (t - pt)) / (kt - pt); return acc + ((t - pt) * (ps + s)) / 2; }
      acc += ((kt - pt) * (ps + ks)) / 2;
    }
    pt = kt; ps = ks;
  }
  return acc + (t - pt) * ps;
}

// Shot progress helpers: k = local progress of a shot, e = eased. A camera line names the easing.
export const progress = (t, from, to) => Math.min(1, Math.max(0, (t - from) / (to - from)));

// Existing Quick motion functions, with its captured SEED made explicit.
export function createMotion(seed) {
  return {
    at: (t, start, dur) => clamp((t - start) / dur),                       // 0..1 progress; a follower uses at(t - lag, ...)
    back: (k, s = 1.7) => 1 + (s + 1) * (k - 1) ** 3 + s * (k - 1) ** 2,    // ease-out with overshoot: s 1 ≈ 4%, 1.7 ≈ 10%, 2.2 ≈ 15%
    anticipate: (k, amount = 0.15, share = 0.25) => k < share             // wind back by `amount`, then release
      ? -amount * (1 - Math.cos(Math.PI * k / share)) / 2
      : -amount + (1 + amount) * (1 - (1 - (k - share) / (1 - share)) ** 3),
    spring: (tau, zeta = 0.7, f = 2) => {                                  // damped spring tau s after release; zeta 1 firm, 0.7 ≈ 5%, 0.5 ≈ 16%, 0.4 ≈ 25%
      if (tau <= 0) return 0;
      const w = 2 * Math.PI * f;
      if (zeta >= 1) return 1 - Math.exp(-w * tau) * (1 + w * tau);
      const wd = w * Math.sqrt(1 - zeta * zeta);
      return 1 - Math.exp(-zeta * w * tau) * (Math.cos(wd * tau) + zeta * w / wd * Math.sin(wd * tau));
    },
    stagger: (i, n, spread, order = 'seq') => {                            // start delay of item i of n: seq, reverse, center, random (seeded)
      if (n < 2) return 0;
      const u = i / (n - 1);
      const p = order === 'reverse' ? 1 - u : order === 'center' ? Math.abs(2 * u - 1) : order === 'random' ? hash(i + 0.5, seed) : u;
      return p * spread;
    },
    arc: (k, ax, ay, bx, by, bend = 0.15) => {                             // point on a bowed path from a to b (living things move on arcs)
      const dx = bx - ax, dy = by - ay, o = bend * Math.sin(Math.PI * k);
      return [ax + dx * k - dy * o, ay + dy * k + dx * o];
    },
  };
}
