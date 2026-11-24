// Canvas2D drawing helpers extracted from the unchanged Quick reference.
// All film-specific inputs are instance-owned; no DOM, clock or renderer.
// The morph alignment cache belongs to this drawing instance.
import { clamp, hash } from './motion.mjs';

export function createDrawing({ cast = {}, palette = {}, look = {}, seed = 7, hash1 = n => hash(n, seed) } = {}) {
  const TAU = Math.PI * 2;
  // Shape morph: one closed shape becomes another. Both outlines are
  // resampled to n points by length and aligned so the start points match before blending; k from MOTION or EASE.
  const poly = {
    circle: (cx, cy, r, n = 96) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(TAU * i / n - Math.PI / 2), cy + r * Math.sin(TAU * i / n - Math.PI / 2)]),
    rect: (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
    star: (cx, cy, r, points = 5, inner = 0.45) => Array.from({ length: points * 2 }, (_, i) => {
      const a = Math.PI * i / points - Math.PI / 2, rr = i % 2 ? r * inner : r; return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]; }),
  };
  function resampleShape(pts, n) {
    const seg = pts.map((p, i) => Math.hypot(pts[(i + 1) % pts.length][0] - p[0], pts[(i + 1) % pts.length][1] - p[1]));
    const total = seg.reduce((a, b) => a + b, 0), out = [];
    for (let j = 0, i = 0, acc = 0; j < n; j++) {
      const d = total * j / n;
      while (acc + seg[i] < d && i < pts.length - 1) acc += seg[i++];
      const u = seg[i] ? (d - acc) / seg[i] : 0, p = pts[i], q = pts[(i + 1) % pts.length];
      out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]);
    }
    return out;
  }
  const morphPairs = new Map();
  function morphShape(A, B, k, n = 96) {
    const key = `${n}|${A.join(';')}|${B.join(';')}`;           // every point: two shapes never share an alignment
    if (morphPairs.size > 256) morphPairs.clear();              // shapes that change per frame: the cache stays small
    if (!morphPairs.has(key)) {                                 // the alignment depends only on A, B, n: frames stay pure
      const a = resampleShape(A, n), b = resampleShape(B, n);
      let best = 0, bestD = Infinity;
      for (let s = 0; s < n; s++) {
        let d = 0; for (let i = 0; i < n; i += 4) { const q = b[(i + s) % n]; d += (a[i][0] - q[0]) ** 2 + (a[i][1] - q[1]) ** 2; }
        if (d < bestD) { bestD = d; best = s; }
      }
      morphPairs.set(key, [a, b.map((_, i) => b[(i + best) % n])]);
    }
    const [a, b] = morphPairs.get(key);
    return a.map((p, i) => [p[0] + (b[i][0] - p[0]) * k, p[1] + (b[i][1] - p[1]) * k]);
  }
  function fillShape(g, pts, color, alpha = 1) {
    g.globalAlpha = alpha; g.fillStyle = color; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath(); g.fill(); g.globalAlpha = 1;
  }

  function shade(hex, light) {
    let l = clamp(light);
    if (look.steps > 1) l = Math.round(l * (look.steps - 1)) / (look.steps - 1);
    const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
    const m = l < 0.5 ? c.map((v) => v * (0.45 + 1.1 * l)) : c.map((v) => v + (255 - v) * (l - 0.5) * 0.9);
    return `rgb(${m.map((v) => Math.round(clamp(v, 0, 255))).join(',')})`;
  }

  // ---- Characters (KIT/references/characters.md): a stylised rig, never a realistic person. CAST in the FILM section
  // names each actor's design; character() draws one at a time t with a view, an emotion and an action.
  // Bean body, rubber-hose limbs with mitt hands, a round head; every part a pure function of t (blinks and boil seeded).
  const EMOTIONS = {   // brow (+ worried, - cross), browY lift, eye openness, pupil size, mouth, head tilt, shoulders, lean, extras
    neutral: { brow: 0, eye: 1, mouth: 'flat' },
    happy: { brow: 0.15, eye: 0.95, mouth: 'smile' },
    laugh: { brow: 0.2, eye: 0, mouth: 'grin', tilt: -0.1, bounce: 1 },
    sad: { brow: 0.55, eye: 0.7, mouth: 'frown', tilt: 0.12, sh: -0.6, look: [0, 0.35] },
    cry: { brow: 0.65, eye: 0.45, mouth: 'wobble', tilt: 0.1, sh: -0.8, tears: 1 },
    angry: { brow: -0.6, eye: 0.85, mouth: 'frown', lean: 0.06, sh: 0.3 },
    surprised: { brow: 0.25, browY: 0.12, eye: 1.25, pupil: 0.7, mouth: 'o' },
    scared: { brow: 0.5, browY: 0.08, eye: 1.2, pupil: 0.6, mouth: 'wobble', sh: 0.6, sweat: 1, lean: -0.05 },
    proud: { brow: -0.05, eye: 0.7, mouth: 'smirk', tilt: -0.12, lean: -0.05 },
    shy: { brow: 0.3, eye: 0.8, mouth: 'small', tilt: 0.14, blush: 1, look: [0.3, 0.4], sh: 0.2 },
    thinking: { brow: 0.2, browAsym: 0.25, eye: 0.9, mouth: 'side', tilt: 0.08, look: [0.4, -0.45] },
    tired: { brow: 0.2, eye: 0.4, mouth: 'flat', sh: -0.5, lean: 0.06, tilt: 0.06 },
    determined: { brow: -0.35, eye: 0.85, mouth: 'tight', lean: 0.07 },
    love: { brow: 0.2, eye: 0.85, mouth: 'smile', blush: 1, tilt: -0.08 },
    disgusted: { brow: -0.25, browAsym: -0.2, eye: 0.65, mouth: 'side', tilt: -0.06, lean: -0.06 },
    confused: { brow: 0.1, browAsym: 0.35, eye: 1, mouth: 'wobble', tilt: 0.16 },
  };
  // One action's joint angles at progress p (seconds for cycles, 0..1 for jump): limb angles from hanging straight down,
  // + forward; elbows and knees bend; bob lifts the body; sq squashes (1 = none).
  function actionPose(action, p) {
    const s = Math.sin, P = { la: 0.12, le: 0.15, ra: -0.12, re: 0.15, lh: 0, lk: 0, rh: 0, rk: 0, bob: 0, sq: 1, lean: 0, nod: 0, turn: 0, raise: [0, 0] };
    const cyc = (len) => TAU * p / len;
    if (action === 'idle') { const b = s(cyc(3.6)); P.bob = 0.004 * b; P.sq = 1 + 0.01 * b; }
    else if (action === 'walk' || action === 'run') {
      const run = action === 'run', ph = cyc(run ? 0.56 : 0.92), A = run ? 0.85 : 0.45;
      P.lh = A * s(ph); P.rh = -A * s(ph); P.lk = (run ? 1.3 : 0.6) * Math.max(0, s(ph + 1.6)); P.rk = (run ? 1.3 : 0.6) * Math.max(0, s(ph + 1.6 + Math.PI));
      P.la = -A * 0.9 * s(ph); P.ra = A * 0.9 * s(ph); P.le = P.re = run ? 1.4 : 0.35;
      P.bob = (run ? 0.035 : 0.016) * Math.abs(s(ph)); P.lean = run ? 0.14 : 0.03;
    } else if (action === 'wave') { P.raise = [0, 1]; P.ra = -2.5; P.re = 0.6 + 0.4 * s(cyc(0.42)); }
    else if (action === 'cheer') { const b = Math.abs(s(cyc(0.5))); P.raise = [1, 1]; P.la = -2.8 + 0.15 * b; P.ra = -2.8 + 0.15 * b; P.le = P.re = 0.2; P.bob = 0.03 * b; }
    else if (action === 'point') { P.raise = [0, 0.5]; P.ra = -1.55; P.re = 0.05; }
    else if (action === 'nod') { P.nod = 0.16 * s(cyc(0.5)); }
    else if (action === 'shake') { P.turn = 0.35 * s(cyc(0.45)); }
    else if (action === 'dance') { const ph = cyc(0.5); P.lean = 0.1 * s(ph); P.la = -1.6 + 1.2 * s(ph); P.ra = -1.6 - 1.2 * s(ph); P.raise = [0.6, 0.6]; P.bob = 0.025 * Math.abs(s(ph)); P.lk = P.rk = 0.25 + 0.2 * s(ph * 2); }
    else if (action === 'sit') { P.lh = P.rh = 1.5; P.lk = P.rk = 1.5; P.bob = -0.17; P.la = 0.4; P.ra = 0.3; P.le = P.re = 0.9; }
    else if (action === 'jump') {
      const k = clamp(p);
      if (k < 0.2) { const a = k / 0.2; P.sq = 1 - 0.14 * Math.sin(Math.PI * a / 2); P.lk = P.rk = 0.9 * a; P.lh = P.rh = -0.45 * a; P.la = P.ra = 0.6 * a; }
      else if (k < 0.82) { const a = (k - 0.2) / 0.62; P.bob = 0.34 * Math.sin(Math.PI * a); P.sq = 1 + 0.12 * Math.max(0, 1 - a * 3); P.raise = [1, 1]; P.la = P.ra = -2.6; P.lk = P.rk = 0.5 * a; }
      else { const a = (k - 0.82) / 0.18; P.sq = 1 - 0.12 * Math.sin(Math.PI * a); P.lk = P.rk = 0.8 * Math.sin(Math.PI * a); }
    }
    return P;
  }
  function characterLimb(g, a, b, c, w, color, ow, out) {   // a hose from a through bend b to c, outline first
    for (const [col, lw] of [[out, w + ow * 2], [color, w]]) {
      g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo(b[0], b[1], c[0], c[1]); g.stroke();
    }
  }
  function characterDot(g, x, y, r, fill, ow, out, ry = r) {
    g.fillStyle = out; g.beginPath(); g.ellipse(x, y, r + ow, ry + ow, 0, 0, TAU); g.fill();
    g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, r, ry, 0, 0, TAU); g.fill();
  }
  // who: a CAST name; (x, y): the ground point between the feet; h: height in px; pose: { view: front | three | side |
  // back, face: 1 right | -1 left, emotion, action, p (action progress: seconds, or 0..1 for jump), talk 0..1, look [x, y],
  // boil (line boil on twos) }; t: film time (blinks, boil, tears).
  function character(g, S, who, x, y, h, pose = {}, t = 0) {
    const C = { skin: '#e9b48c', hair: '#2a1d16', hairStyle: 'short', top: '#3d6fb6', bottom: '#2b2f3a', shoes: '#1b1b1f', outline: '#14110f', build: 1, ...(cast[who] || {}) };
    const view = pose.view || 'front', f = pose.face || 1, E = { ...EMOTIONS.neutral, ...(EMOTIONS[pose.emotion] || {}) };
    const A = actionPose(pose.action || 'idle', pose.p ?? t), ow = Math.max(1, h * 0.008), side = view === 'side', front = view === 'front' || view === 'back';
    const salt = [...String(who)].reduce((s, ch) => s + ch.charCodeAt(0), 0);
    const boil = pose.boil ? (i) => (hash1(Math.floor(t * 12) * 13 + i + salt) - 0.5) * h * 0.006 : () => 0;
    const bounce = E.bounce ? Math.abs(Math.sin(TAU * t / 0.35)) * 0.012 : 0;
    const lift = (A.bob + bounce) * h, sq = A.sq, lean = (A.lean + (E.lean || 0)) * f;
    g.save(); g.translate(x, y);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.ellipse(0, 0, h * 0.16 * (1 - Math.min(0.5, A.bob * 1.5)), h * 0.025, 0, 0, TAU); g.fill();
    g.translate(0, -lift); g.scale(1 / Math.sqrt(sq), sq);
    const hipY = -0.36 * h, shY = -0.63 * h + (E.sh || 0) * 0.02 * h, bw = 0.135 * h * C.build, lw = 0.06 * h;
    const hipX = lean * 0.36 * h * 0.3, shX = lean * 0.63 * h * 0.5;
    const leg = (s, hip, knee) => {         // s: -1 far/left, +1 near/right; returns the three points
      const o = side ? 0 : s * 0.055 * h, top = [hipX + o + boil(s), hipY];
      if (side) {
        const k = [top[0] + f * Math.sin(hip) * 0.18 * h, top[1] + Math.cos(hip) * 0.18 * h];
        const fa = hip - knee;
        return [top, k, [k[0] + f * Math.sin(fa) * 0.18 * h, k[1] + Math.cos(fa) * 0.18 * h + boil(s + 3)]];
      }
      const short = 1 - 0.35 * Math.abs(Math.sin(hip)) - 0.25 * Math.sin(knee / 2);
      const k = [top[0] + s * 0.01 * h, top[1] + 0.18 * h * short];
      return [top, k, [k[0] + s * 0.01 * h, Math.min(0, k[1] + 0.18 * h * short) + boil(s + 3)]];
    };
    const arm = (s, ang, el, raise) => {
      const sh = [shX + (side ? f * 0.02 * h : s * bw * 0.85) + boil(s + 7), shY + 0.03 * h];
      let a1, a2;
      if (side) { a1 = ang; a2 = ang - el; return [sh, [sh[0] + f * Math.sin(a1) * 0.15 * h, sh[1] + Math.cos(a1) * 0.15 * h], [sh[0] + f * (Math.sin(a1) * 0.15 + Math.sin(a2) * 0.15) * h, sh[1] + (Math.cos(a1) * 0.15 + Math.cos(a2) * 0.15) * h]]; }
      const up = raise ? clamp((1 - Math.cos(ang)) / 2) * Math.PI * 0.95 : 0.16 + 0.12 * Math.sin(ang);
      a1 = s * up; a2 = a1 + s * el * 0.55;
      const e = [sh[0] + Math.sin(a1) * 0.15 * h, sh[1] + Math.cos(a1) * 0.15 * h];
      return [sh, e, [e[0] + Math.sin(a2) * 0.15 * h, e[1] + Math.cos(a2) * 0.15 * h]];
    };
    const legs = [leg(-1, A.lh, A.lk), leg(1, A.rh, A.rk)];
    const arms = [arm(-1, A.la, A.le, A.raise[0]), arm(1, A.ra, A.re, A.raise[1])];
    const drawLeg = (L, far) => { characterLimb(g, L[0], L[1], L[2], lw, far && side ? shade(C.bottom, -0.25) : C.bottom, ow, C.outline);
      characterDot(g, L[2][0] + (side ? f * 0.02 * h : 0), L[2][1], 0.045 * h, C.shoes, ow, C.outline, 0.025 * h); };
    const drawArm = (R, far) => { characterLimb(g, R[0], R[1], R[2], lw * 0.82, far && side ? shade(C.top, -0.25) : C.top, ow, C.outline);
      characterDot(g, R[2][0], R[2][1], 0.032 * h, C.skin, ow, C.outline); };
    if (side) { drawArm(arms[0], true); drawLeg(legs[0], true); }
    else { drawLeg(legs[0]); drawLeg(legs[1]); }
    // torso: a bean from the shoulders to the hips
    g.fillStyle = C.outline; g.beginPath(); g.ellipse((shX + hipX) / 2, (shY + hipY) / 2 + 0.01 * h, bw + ow, (hipY - shY) / 2 + 0.05 * h + ow, lean * 0.5, 0, TAU); g.fill();
    g.fillStyle = C.top; g.beginPath(); g.ellipse((shX + hipX) / 2, (shY + hipY) / 2 + 0.01 * h, bw, (hipY - shY) / 2 + 0.05 * h, lean * 0.5, 0, TAU); g.fill();
    if (side) { drawLeg(legs[1]); drawArm(arms[1]); } else { drawArm(arms[0]); drawArm(arms[1]); }
    // head
    const r = 0.135 * h, hx = shX * 1.3 + (pose.view === 'three' ? f * 0.01 * h : 0) + boil(11), hy = shY - r * 0.95;
    g.save(); g.translate(hx, hy); g.rotate(((E.tilt || 0) + A.nod) * (side ? f : 1) + (view === 'three' ? 0.03 * f : 0));
    const turn = view === 'three' ? 0.42 * f : side ? 0.95 * f : 0, tt = turn + A.turn;
    characterHair(g, C, r, view, f, t, true, ow);
    if (view !== 'back' && !side) { characterDot(g, -r * 0.98, r * 0.1, r * 0.18, C.skin, ow, C.outline); characterDot(g, r * 0.98, r * 0.1, r * 0.18, C.skin, ow, C.outline); }
    characterDot(g, 0, 0, r, C.skin, ow, C.outline, r * 1.04);
    if (side) { g.fillStyle = C.skin; g.strokeStyle = C.outline; g.lineWidth = ow; g.beginPath(); g.ellipse(f * r * 0.98, r * 0.12, r * 0.13, r * 0.11, 0, 0, TAU); g.fill(); g.stroke(); }
    if (view === 'back' && C.hairStyle !== 'bald') { g.fillStyle = C.hair; g.strokeStyle = C.outline; g.lineWidth = ow;   // the back of the head
      g.beginPath(); g.ellipse(0, C.hairStyle === 'short' || C.hairStyle === 'cap' ? -r * 0.15 : r * 0.05, r * 1.04, C.hairStyle === 'short' || C.hairStyle === 'cap' ? r * 0.9 : r * 1.08, 0, 0, TAU); g.fill(); g.stroke(); }
    characterHair(g, C, r, view, f, t, false, ow);
    if (view !== 'back') characterFace(g, C, E, r, tt, side, f, pose, t, salt, ow);   // over the fringe: brows carry half the feeling
    g.restore(); g.restore();
  }
  function characterFace(g, C, E, r, turn, side, f, pose, t, salt, ow) {
    const cx = Math.sin(turn) * r * 0.55, look = pose.look || E.look || [0, 0];
    const blink = (hash1(Math.floor(t / 3.1) + salt) * 3.1 + 0.4), bl = Math.abs(t % 3.1 - blink) < 0.06 ? 0.08 : 1;
    const open = (E.eye ?? 1) * bl, eyes = side ? [f * 0.45] : [-0.36, 0.36];
    for (const e of eyes) {
      const far = !side && Math.sign(e) === -Math.sign(turn) && Math.abs(turn) > 0.1;
      const ex = cx + e * r * (side ? 1 : 1 - Math.abs(turn) * 0.35), ey = -r * 0.08, sz = far ? 0.82 : 1;
      if (open < 0.12) {           // closed: a happy arc when laughing, a line when blinking
        g.strokeStyle = C.outline; g.lineWidth = ow * 1.3; g.lineCap = 'round'; g.beginPath();
        if (E.mouth === 'grin') g.arc(ex, ey + r * 0.04, r * 0.11 * sz, Math.PI * 1.15, Math.PI * 1.85); else { g.moveTo(ex - r * 0.1 * sz, ey); g.lineTo(ex + r * 0.1 * sz, ey); }
        g.stroke();
      } else {
        characterDot(g, ex, ey, r * 0.12 * sz, '#fbf8f2', ow * 0.7, C.outline, r * 0.16 * sz * Math.min(1.25, open));
        g.fillStyle = C.outline; g.beginPath(); g.arc(ex + look[0] * r * 0.06 + (side ? f * r * 0.03 : 0), ey + look[1] * r * 0.06, r * 0.07 * sz * (E.pupil || 1), 0, TAU); g.fill();
      }
      const by = ey - r * (0.24 + (E.browY || 0)) - (1 - Math.min(1, open)) * r * 0.04, asym = (E.browAsym || 0) * Math.sign(e || 1);
      const tilt = ((E.brow || 0) + asym) * Math.sign(e || f) * 0.5;
      g.strokeStyle = C.outline; g.lineWidth = r * 0.065; g.lineCap = 'round';
      g.beginPath(); g.moveTo(ex - r * 0.13, by - tilt * r * 0.18); g.lineTo(ex + r * 0.13, by + tilt * r * 0.18); g.stroke();
    }
    const mx = cx + (side ? f * r * 0.35 : 0), my = r * 0.45, mw = r * (side ? 0.22 : 0.34), talk = clamp(pose.talk || 0);
    g.strokeStyle = C.outline; g.fillStyle = '#5a1d1d'; g.lineWidth = ow * 1.2; g.lineCap = 'round';
    const m = E.mouth;
    g.beginPath();
    if (talk > 0.05 || m === 'o' || m === 'grin') {
      const oh = m === 'o' ? r * 0.12 : m === 'grin' ? r * 0.16 : r * 0.04 + talk * r * 0.16, ow2 = m === 'o' ? r * 0.09 : mw * 0.8;
      if (m === 'grin') { g.moveTo(mx - mw, my - r * 0.04); g.quadraticCurveTo(mx, my + oh * 1.6, mx + mw, my - r * 0.04); g.closePath(); }
      else g.ellipse(mx, my, ow2, oh, 0, 0, TAU);
      g.fill(); g.stroke();
    } else {
      const curve = { smile: 0.14, small: 0.08, frown: -0.12, flat: 0, tight: 0, side: 0.02, smirk: 0.06, wobble: 0 }[m] ?? 0;
      const w = m === 'small' || m === 'tight' ? mw * 0.6 : mw;
      if (m === 'wobble') { g.moveTo(mx - w, my); for (let i = 1; i <= 6; i++) g.lineTo(mx - w + (2 * w * i) / 6, my + (i % 2 ? -1 : 1) * r * 0.03); }
      else if (m === 'smirk' || m === 'side') { g.moveTo(mx - w * 0.8, my + r * 0.02); g.quadraticCurveTo(mx, my + curve * r, mx + w, my - r * 0.06); }
      else { g.moveTo(mx - w, my - curve * r * 0.3); g.quadraticCurveTo(mx, my + curve * r, mx + w, my - curve * r * 0.3); }
      g.stroke();
    }
    if (E.blush) { g.fillStyle = 'rgba(232,96,96,0.35)'; for (const s of side ? [f * 0.35] : [-0.48, 0.48]) { g.beginPath(); g.ellipse(cx + s * r, r * 0.22, r * 0.12, r * 0.06, 0, 0, TAU); g.fill(); } }
    if (E.tears) { g.fillStyle = '#9fd3f5'; for (const e of eyes) { const k = (t * 1.3 + (e > 0 ? 0.5 : 0)) % 1; g.beginPath(); g.ellipse(cx + e * r, r * (0.08 + k * 0.6), r * 0.04, r * 0.06, 0, 0, TAU); g.fill(); } }
    if (E.sweat) { g.fillStyle = '#9fd3f5'; g.beginPath(); g.ellipse(cx + r * 0.75, -r * 0.35 + (t * 0.4 % 0.3) * r, r * 0.05, r * 0.08, 0, 0, TAU); g.fill(); }
  }
  function characterHair(g, C, r, view, f, t, back, ow) {
    const st = C.hairStyle, sway = Math.sin(TAU * t / 2.4) * r * 0.03;
    g.fillStyle = C.hair; g.strokeStyle = C.outline; g.lineWidth = ow;
    const blob = (cx, cy, rx, ry) => { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.fill(); g.stroke(); };
    if (back) {                     // behind the head: long hair, a bun, the back of a bob
      if (st === 'long') for (const s of view === 'side' ? [-f] : [-1, 1]) blob(s * r * 0.88 + sway, r * 0.55, r * 0.34, r * 0.95);   // locks to the shoulders
      if (st === 'bob' || view === 'back') blob(0, r * 0.15, r * 1.06, r * 0.95);
      if (st === 'bun') blob(view === 'side' ? -f * r * 0.85 : 0, -r * 0.95, r * 0.35, r * 0.32);
      return;
    }
    if (st === 'bald' || view === 'back') return;
    if (st === 'curly') { for (let i = 0; i < 7; i++) { const a = Math.PI * (1.05 + i * 0.15); blob(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85, r * 0.26, r * 0.26); } return; }
    if (st === 'cap') {             // a cap with a brim toward the face
      g.beginPath(); g.ellipse(0, -r * 0.35, r * 1.02, r * 0.72, 0, Math.PI, TAU); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(view === 'side' ? f * r * 0.85 : 0, -r * 0.38, view === 'side' ? r * 0.55 : r * 0.9, r * 0.12, 0, 0, TAU); g.fill(); g.stroke(); return;
    }
    const ox = view === 'side' ? -f * r * 0.1 : view === 'three' ? -f * r * 0.06 : 0;   // a dome with a fringe on the brow
    g.beginPath(); g.ellipse(ox, -r * 0.12, r * 1.07, r * 0.98, 0, Math.PI * 1.04, TAU * 0.98);
    const fx = view === 'side' ? f : view === 'three' ? f * 0.6 : 0;
    g.quadraticCurveTo(r * (0.55 + 0.3 * fx), -r * 0.42, r * (0.1 + 0.25 * fx), -r * 0.6);
    g.quadraticCurveTo(-r * (0.3 - 0.2 * fx), -r * 0.46, -r * 1.04 + ox, -r * 0.3); g.closePath(); g.fill(); g.stroke();
    if (st === 'bob') { for (const s of view === 'side' ? [-f] : [-1, 1]) { g.beginPath(); g.ellipse(s * r * 0.9 + sway, r * 0.1, r * 0.22, r * 0.62, 0, 0, TAU); g.fill(); g.stroke(); } }
  }
  // The model sheet: every view, emotion and action of one actor on one frame (film.html?modelsheet=<name>), checked
  // before any scene uses the character (KIT/references/characters.md).
  function modelSheet(g, S, who) {
    const { W, H } = S;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = palette.bg || '#f3efe6'; g.fillRect(0, 0, W, H);
    const ink = palette.ink || '#222', lab = (s, x, y) => { g.fillStyle = ink; g.font = `${Math.round(S.u * 0.022)}px sans-serif`; g.textAlign = 'center'; g.fillText(s, x, y); };
    const views = ['front', 'three', 'side', 'back'], emo = Object.keys(EMOTIONS), acts = [['walk', 0.0], ['walk', 0.23], ['run', 0.14], ['jump', 0.1], ['jump', 0.5], ['jump', 0.9], ['wave', 0.2], ['cheer', 0.1], ['point', 0], ['dance', 0.12], ['sit', 0]];
    const rowH = H / 3.4, big = rowH * 0.85;
    views.forEach((v, i) => { const x = W * (i + 0.5) / 4; character(g, S, who, x, rowH * 0.95, big, { view: v }, 0.5); lab(v, x, rowH * 1.08); });
    const cols = 8, eh = rowH * 0.55;
    emo.forEach((e, i) => {         // busts: the face large enough to judge
      const cw = W / cols, ch = rowH * 0.62, x = cw * ((i % cols) + 0.5), top = rowH * 1.18 + Math.floor(i / cols) * (ch + S.u * 0.035);
      g.save(); g.beginPath(); g.rect(x - cw / 2 + 4, top, cw - 8, ch); g.clip();
      character(g, S, who, x, top + ch * 2.15, ch * 2.4, { view: 'three', face: i % 2 ? -1 : 1, emotion: e }, 1.0); g.restore();
      lab(e, x, top + ch + S.u * 0.025); });
    acts.forEach(([a, p], i) => { const x = W * (i + 0.5) / acts.length, y = H * 0.955;
      character(g, S, who, x, y, rowH * 0.5, { view: a === 'walk' || a === 'run' || a === 'sit' ? 'side' : 'front', action: a, p }, p); lab(a, x, H * 0.985); });
  }

  return { poly, resampleShape, morphShape, fillShape, shade, EMOTIONS, actionPose, characterLimb, characterDot, character, characterFace, characterHair, modelSheet };
}
