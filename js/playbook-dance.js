/* js/playbook-dance.js — Buddy's routine for the playbook hero.
 *
 * A hip-hop set in 8-counts: he starts out nodding in his corner, catches the
 * vibe, then works through phrases — step-touch with his arms swinging up and
 * down, popping hits (crossed arms, one arm up, a T, punches), the robot,
 * lunges with an arm arched over his head, kicks, a spin — and every couple of
 * phrases he struts off to a new spot, glancing at you as he goes.
 *
 * Pure numbers, no three.js: createDancer() keeps the routine, and update(beat)
 * returns where everything is for buddy.pose({ dance }) (js/home/buddy-model.js):
 *
 *   const d = createDancer({ random });
 *   d.setRoam(1.2);                    // how far (m) he may wander either side
 *   const f = d.update(beat, dt);      // beat in beats, dt in seconds
 *   f.yaw, f.pos [x, z]                // where buddy.object stands and faces
 *   f.pelvis, f.waist, f.chest, f.head, f.feet.L/R [x,y,z], f.arms.L/R {off, pole}
 *   d.cheer()                          // jump up, arms up (button hover)
 *
 * Every pose is a key on a track at a count of the phrase. Arms are keyed as
 * angles (elevation, swing, reach) so they sweep in arcs instead of folding
 * through the body; feet are keyed in the world so they stay planted while he
 * moves, and lift in an arc when they step.
 */

export const TURN = -0.35;               // "front": a little toward the headline
const D2R = Math.PI / 180;
const REACH = 1.045;                     // shoulder to fingertip, rig metres
const LEG = 1.15;                        // hip to ankle, a hair short of straight
const HIP = { x: 0.145, y: 1.27 };       // hip pivot from the rig origin (standing)
const ANKLE_UP = 0.09;                   // ankle pivot above the sole point
const STANCE = 0.2;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const lerp = (a, b, u) => a + (b - a) * u;

// Arm shapes: [elevation°, swing° (0 out to the side, 90 forward, >90 across
// the body), reach 0..1, elbow pole x, y, z]. x is mirrored for the right arm.
const ARM = {
  down:     [-82, 15, 0.96, 0.9, -0.3, -1],
  low:      [-45, 25, 0.97, 0.9, -0.6, -0.8],   // low and wide, palms out
  frame:    [-55, 20, 0.82, 1, -0.2, -0.6],
  out:      [2, 8, 0.97, 0.3, -1, -0.6],         // the T
  upOut:    [48, 12, 0.97, 0.5, -1, -0.4],       // the V
  up:       [80, 40, 0.96, 1, 0, -0.3],          // straight up
  arc:      [56, 165, 0.74, 1, 0.5, 0],          // arched over his head
  crossHi:  [-25, 141, 0.75, 0.6, -1, -0.4],     // arms crossed on the chest
  crossLo:  [-31, 141, 0.77, 0.6, -1, -0.4],
  chest:    [-12, 118, 0.42, 1, -0.6, -0.2],     // fist to the chest
  punch:    [6, 84, 0.98, 0.6, -1, -0.2],
  point:    [38, 70, 0.98, 0.6, -1, -0.2],       // pointing out at you
  hip:      [-78, 150, 0.64, 1.2, -0.1, -0.3],   // hand on hip
  rLevel:   [-35, 84, 0.7, 0.5, -1, -0.5],       // robot: forearm level
  rUp:      [55, 5, 0.7, 1.5, -0.2, -0.2],       // robot: forearm up
  pumpUp:   [-40, 73, 0.55, 0.6, -1, -0.6],
  pumpDown: [-58, 73, 0.72, 0.6, -1, -0.6],
  flex:     [30, 6, 0.58, 1, -1, -0.2],
  fwd:      [-35, 80, 0.95, 0.6, -0.8, -0.8],    // walking swing, forward
  back:     [-65, -60, 0.95, 0.6, -0.6, -1],     // walking swing, back
  waveHi:   [76, 28, 0.86, 0.5, -1, -0.4],       // hello: hand high
  waveLo:   [50, 28, 0.86, 0.5, -1, -0.4],       // hello: hand out
};
const armKey = (L, R) => [...ARM[L], ...ARM[R]];

// Body: drop, rise, shift, twist, lean, tilt, head yaw, head pitch (+ down), head roll.
const B = (o = {}) => [o.drop || 0, o.rise || 0, o.shift || 0, o.twist || 0, o.lean || 0, o.tilt || 0, o.hy || 0, o.hp || 0, o.hr || 0];

// How each key is reached. A hit holds the last pose, then snaps in just
// before the count, swinging a touch past it; a snap is the robot's, flat;
// swing and flow
// take the whole gap.
const EASE = {
  flow: smooth,
  swing: (p) => 0.5 - 0.5 * Math.cos(Math.PI * p),
  snap: smooth,
  hit: (p) => smooth(p) + 0.2 * Math.sin(Math.PI * p) * p * p,
};
const DUR = { flow: Infinity, swing: Infinity, snap: 0.26, hit: 0.44 };

// --- the phrases -------------------------------------------------------------------
// beats; bounce (the down-on-the-beat dip, m); ease (default for the arms);
// arms [count, L, R, ease]; body [count, {…}, ease]; feet [count, side, x, z,
// lift, dur] in the phrase's own frame (x his left, z forward); yaw [count,
// turn, dur]; ride [from, to]: the feet turn with him (the spin).
const PHRASES = {
  // In the corner, not there yet: nodding, shoulders going.
  vibe: () => ({
    beats: 4, bounce: 0.06, ease: 'swing',
    arms: [[1, 'pumpDown', 'pumpDown'], [2, 'pumpUp', 'pumpDown'], [3, 'pumpDown', 'pumpUp'], [4, 'pumpUp', 'pumpUp']],
    body: [[1, { twist: 0.12, hr: 0.1 }], [2, { twist: -0.12, hr: -0.1 }], [3, { twist: 0.12, hr: 0.1 }], [4, { twist: 0, hp: -0.1 }]],
    feet: [[1, 'L', STANCE, 0, 0], [1, 'R', -STANCE, 0, 0], [2, 'R', -0.3, 0.04, 0.05], [4, 'R', -STANCE, 0, 0.05]],
  }),
  // Step-touch side to side, arms swinging up and down.
  groove: () => ({
    beats: 8, bounce: 0.075, ease: 'swing',
    arms: [[1, 'upOut', 'low'], [2, 'low', 'upOut'], [3, 'upOut', 'low'], [4, 'up', 'up', 'hit'],
           [5, 'low', 'upOut'], [6, 'upOut', 'low'], [7, 'low', 'upOut'], [8, 'low', 'low', 'hit']],
    body: [[1, { twist: 0.28, tilt: -0.1, hy: 0.2 }], [2, { twist: 0.1 }], [3, { twist: -0.1, tilt: 0.08 }], [4, { drop: 0.04, hp: -0.25 }],
           [5, { twist: -0.28, tilt: 0.1, hy: -0.2 }], [6, { twist: -0.1 }], [7, { twist: 0.1, tilt: -0.08 }], [8, { drop: 0.16, hp: 0.15 }]],
    feet: [[1, 'L', 0.55, 0, 0.08], [2, 'R', 0.15, 0, 0.06], [3, 'R', -STANCE, 0, 0.06], [4, 'L', STANCE, 0, 0.06],
           [5, 'R', -0.55, 0, 0.08], [6, 'L', -0.15, 0, 0.06], [7, 'L', STANCE, 0, 0.06], [8, 'R', -STANCE, 0, 0.06]],
  }),
  // Popping: a hit on every count.
  hits: () => ({
    beats: 8, bounce: 0.02, ease: 'hit',
    arms: [[1, 'low', 'low'], [2, 'crossHi', 'crossLo'], [3, 'up', 'hip'], [4, 'hip', 'up'],
           [5, 'out', 'out'], [6, 'chest', 'chest'], [7, 'punch', 'chest'], [7.5, 'chest', 'punch'], [8, 'upOut', 'upOut']],
    body: [[1, { drop: 0.16, hp: -0.1 }, 'hit'], [2, { drop: 0.2, twist: 0.2, hp: 0.18 }, 'hit'], [3, { drop: 0.14, twist: -0.25, hy: -0.35, tilt: 0.12 }, 'hit'],
           [4, { drop: 0.14, twist: 0.25, hy: 0.35, tilt: -0.12 }, 'hit'], [5, { drop: 0.12 }, 'hit'], [6, { drop: 0.24, hp: 0.28, lean: 0.15 }, 'hit'],
           [7, { drop: 0.16, twist: -0.38, hy: -0.2 }, 'hit'], [7.5, { drop: 0.16, twist: 0.38, hy: 0.2 }, 'hit'], [8, { drop: 0.08, hp: -0.3, lean: -0.1 }, 'hit']],
    feet: [[0.7, 'L', 0.46, 0, 0.07, 0.35], [0.7, 'R', -0.46, 0, 0.07, 0.35]],
  }),
  // The robot: stiff stepped poses, the head snapping.
  robot: () => ({
    beats: 8, bounce: 0, ease: 'snap',
    arms: [[1, 'rLevel', 'rLevel'], [2, 'rUp', 'rLevel'], [3, 'rLevel', 'rUp'], [4, 'rUp', 'rUp'],
           [5, 'crossHi', 'crossLo'], [6, 'rLevel', 'rLevel'], [6.5, 'rUp', 'rLevel'], [7, 'rLevel', 'rUp'], [8, 'rLevel', 'rLevel']],
    body: [[1, { drop: 0.06 }, 'snap'], [2, { drop: 0.06, hy: 0.42, twist: 0.15 }, 'snap'], [3, { drop: 0.06, hy: -0.42, twist: -0.15 }, 'snap'],
           [4, { drop: 0.06, hp: -0.18 }, 'snap'], [5, { drop: 0.12, hy: 0.3, twist: 0.1 }, 'snap'], [6, { drop: 0.06, hy: -0.3 }, 'snap'],
           [6.5, { drop: 0.06, hy: 0.4, twist: 0.15 }, 'snap'], [7, { drop: 0.06, hy: -0.4, twist: -0.15 }, 'snap'], [8, { drop: 0.06 }, 'snap']],
    feet: [[2, 'L', 0.34, 0, 0, 0.16], [4, 'R', -0.34, 0, 0, 0.16], [6, 'L', STANCE, 0, 0, 0.16], [8, 'R', -STANCE, 0, 0, 0.16]],
  }),
  // Lunge out, an arm arched over his head; back; the other side.
  lunge: () => ({
    beats: 8, bounce: 0.02, ease: 'hit',
    arms: [[1, 'arc', 'low'], [2, 'arc', 'frame'], [3, 'down', 'down'], [4, 'upOut', 'upOut'],
           [5, 'low', 'arc'], [6, 'frame', 'arc'], [7, 'down', 'down'], [8, 'flex', 'flex']],
    body: [[1, { drop: 0.26, tilt: 0.28, hy: -0.35, twist: -0.15 }, 'hit'], [2, { drop: 0.3, tilt: 0.3, hy: -0.3, twist: -0.2 }, 'hit'],
           [3, { drop: 0.08 }, 'hit'], [4, { drop: 0.04, hp: -0.25 }, 'hit'],
           [5, { drop: 0.26, tilt: -0.28, hy: 0.35, twist: 0.15 }, 'hit'], [6, { drop: 0.3, tilt: -0.3, hy: 0.3, twist: 0.2 }, 'hit'],
           [7, { drop: 0.08 }, 'hit'], [8, { drop: 0.16, hp: -0.12 }, 'hit']],
    feet: [[1, 'R', -0.74, 0.06, 0.08, 0.4], [1, 'L', 0.18, -0.04, 0, 0.4], [3, 'R', -STANCE, 0, 0.08], [3, 'L', STANCE, 0, 0],
           [5, 'L', 0.74, 0.06, 0.08, 0.4], [5, 'R', -0.18, -0.04, 0, 0.4], [7, 'L', STANCE, 0, 0.08], [7, 'R', -STANCE, 0, 0]],
  }),
  // Kicks with the opposite arm punching, then out wide and a cross.
  kicks: () => ({
    beats: 8, bounce: 0.04, ease: 'hit',
    arms: [[1, 'punch', 'back'], [1.5, 'pumpDown', 'pumpDown', 'flow'], [2, 'back', 'punch'], [2.5, 'pumpDown', 'pumpDown', 'flow'],
           [3, 'punch', 'back'], [3.5, 'pumpDown', 'pumpDown', 'flow'], [4, 'back', 'punch'], [5, 'low', 'low'],
           [6, 'crossHi', 'crossLo'], [7, 'out', 'out'], [8, 'upOut', 'upOut']],
    body: [[1, { twist: -0.3, lean: -0.08 }, 'hit'], [1.5, { drop: 0.06 }], [2, { twist: 0.3, lean: -0.08 }, 'hit'], [2.5, { drop: 0.06 }],
           [3, { twist: -0.3, lean: -0.08 }, 'hit'], [3.5, { drop: 0.06 }], [4, { twist: 0.3, lean: -0.08 }, 'hit'],
           [5, { drop: 0.2 }, 'hit'], [6, { drop: 0.22, hp: 0.22 }, 'hit'], [7, { drop: 0.12 }, 'hit'], [8, { drop: 0.06, hp: -0.28 }, 'hit']],
    feet: [[1, 'R', -0.14, 0.5, 0.36, 0.35], [1.5, 'R', -STANCE, 0, 0, 0.3], [2, 'L', 0.14, 0.5, 0.36, 0.35], [2.5, 'L', STANCE, 0, 0, 0.3],
           [3, 'R', -0.14, 0.5, 0.36, 0.35], [3.5, 'R', -STANCE, 0, 0, 0.3], [4, 'L', 0.14, 0.5, 0.36, 0.35], [4.5, 'L', STANCE, 0, 0, 0.3],
           [5, 'L', 0.45, 0, 0.08, 0.35], [5, 'R', -0.45, 0, 0.08, 0.35], [8, 'L', STANCE, 0, 0.06], [8, 'R', -STANCE, 0, 0.06]],
  }),
  // Wind up, spin, hit the V, point at you, then pump it out.
  spin: () => ({
    beats: 8, bounce: 0.05, ease: 'hit',
    arms: [[1, 'chest', 'chest'], [1.8, 'out', 'out', 'flow'], [2.8, 'out', 'out', 'flow'], [3, 'upOut', 'upOut'], [4, 'point', 'hip'],
           [5, 'pumpUp', 'pumpDown', 'swing'], [6, 'pumpDown', 'pumpUp', 'swing'], [7, 'pumpUp', 'pumpDown', 'swing'], [8, 'low', 'low']],
    body: [[1, { drop: 0.2, twist: 0.45 }, 'hit'], [1.8, { drop: 0.04, rise: 0.04 }, 'flow'], [2.8, { drop: 0.04 }, 'flow'], [3, { drop: 0.12, hp: -0.3 }, 'hit'],
           [4, { drop: 0.1, twist: -0.15, hy: 0.1 }, 'hit'], [5, { twist: 0.15 }, 'flow'], [6, { twist: -0.15 }, 'flow'], [7, { twist: 0.15 }, 'flow'], [8, { drop: 0.14 }, 'hit']],
    feet: [[1, 'L', 0.24, 0, 0], [1, 'R', -0.24, 0, 0], [5, 'L', 0.36, 0, 0.06], [7, 'L', STANCE, 0, 0.06]],
    yaw: [[2.9, Math.PI * 2, 1.4]],
    ride: [1.5, 2.9],
  }),
  // Hello: he's just walked up; a wave at you, then he squares up to dance.
  hello: () => ({
    beats: 6, bounce: 0.03, ease: 'swing',
    arms: [[0.9, 'down', 'waveHi', 'flow'], [1.5, 'down', 'waveLo'], [2, 'down', 'waveHi'], [2.5, 'down', 'waveLo'],
           [3, 'down', 'waveHi'], [3.5, 'down', 'waveLo'], [4, 'down', 'waveHi'], [5.2, 'low', 'low', 'flow']],
    body: [[0.9, { hy: 0.12, tilt: 0.06, hp: -0.1, hr: -0.08 }], [4, { hy: 0.12, tilt: 0.04, hp: -0.06, hr: -0.08 }], [5.5, {}]],
    feet: [],
  }),
  // The button: a jump, arms up, then pointing out at you.
  cheer: () => ({
    beats: 4, bounce: 0.05, ease: 'hit',
    arms: [[0.6, 'upOut', 'upOut'], [1.5, 'up', 'up'], [2, 'upOut', 'upOut'], [2.5, 'up', 'up'], [3, 'point', 'hip'], [4, 'low', 'low', 'flow']],
    body: [[0.4, { drop: 0.18 }, 'flow'], [0.75, { rise: 0.3, hp: -0.3 }, 'flow'], [1.1, { drop: 0.2, hp: -0.25 }, 'flow'],
           [2, { drop: 0.06, hp: -0.3 }, 'flow'], [3, { drop: 0.1, hy: 0.15 }, 'hit'], [4, {}, 'flow']],
    feet: [[0.75, 'L', 0.3, 0, 0.3, 0.3], [0.75, 'R', -0.3, 0, 0.3, 0.3], [1.1, 'L', 0.32, 0, 0, 0.3], [1.1, 'R', -0.32, 0, 0, 0.3],
           [4, 'L', STANCE, 0, 0.05], [4, 'R', -STANCE, 0, 0.05]],
  }),
};
const BAG = [['groove', 3], ['hits', 3], ['robot', 3], ['lunge', 2], ['kicks', 2], ['spin', 2]];

// The strut: turn toward the spot, a step a beat, glancing at you, close, turn
// back to the front, and finish on a hit.
function travelPhrase(from, to, frontYaw, random) {
  const dx = to[0] - from[0], dz = to[1] - from[1], dist = Math.hypot(dx, dz) || 1e-6;
  const fw = [dx / dist, dz / dist], left = [fw[1], -fw[0]];
  const n = Math.max(2, Math.ceil(dist / 0.42));
  const face = Math.atan2(fw[0], fw[1]);
  const glance = clamp(-Math.atan2(Math.sin(face - TURN), Math.cos(face - TURN)) * 0.6, -0.7, 0.7);
  const P = { beats: n + 3, bounce: 0.06, ease: 'swing', arms: [], body: [], feet: [], yaw: [], world: true };
  P.yaw.push([1, Math.atan2(Math.sin(face - frontYaw), Math.cos(face - frontYaw)), 1]);   // the short way round
  const at = (u, s) => [from[0] + fw[0] * dist * u + left[0] * 0.17 * s, from[1] + fw[1] * dist * u + left[1] * 0.17 * s];
  let s = 'L';
  for (let i = 0; i < n; i++) {
    const t = 1 + i, sg = s === 'L' ? 1 : -1, p = at((i + 1) / n, sg);
    P.feet.push([t, s, p[0], p[1], 0.14, 0.55]);
    P.arms.push(s === 'L' ? [t, 'back', 'fwd'] : [t, 'fwd', 'back']);
    P.body.push([t, { twist: -sg * 0.12, lean: 0.06, hy: i % 3 === 1 ? glance : glance * 0.3, hr: sg * 0.06 }, 'swing']);
    s = s === 'L' ? 'R' : 'L';
  }
  const sg = s === 'L' ? 1 : -1, p = at(1, sg);
  P.feet.push([n + 1, s, p[0], p[1], 0.1, 0.5]);
  P.arms.push([n + 1, 'down', 'down']);
  P.body.push([n + 1, {}, 'flow']);
  // Square up to the front.
  P.yaw.push([n + 2, 0, 1]);
  const fl = [Math.cos(frontYaw), -Math.sin(frontYaw)];
  for (const [side, sgn] of [['L', 1], ['R', -1]]) P.feet.push([n + 2, side, to[0] + fl[0] * STANCE * sgn, to[1] + fl[1] * STANCE * sgn, 0.05, 0.6]);
  P.arms.push([n + 2, 'low', 'low', 'flow']);
  const end = [['point', 'hip'], ['flex', 'flex'], ['upOut', 'upOut'], ['hip', 'point']][Math.floor(random() * 4)];
  P.arms.push([n + 3, end[0], end[1], 'hit']);
  P.body.push([n + 2, { drop: 0.1 }, 'flow'], [n + 3, { drop: 0.12, hp: -0.12, hy: end[0] === 'point' ? 0.15 : end[1] === 'point' ? -0.15 : 0 }, 'hit']);
  return P;
}

// --- tracks --------------------------------------------------------------------
// A track is keys [{ t, v, e }]; between keys the value holds, then moves to
// the next key over its ease's duration.
function evalTrack(keys, t) {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].t <= t) i++;
  const a = keys[i], b = keys[i + 1];
  if (!b) return { a: a.v, b: a.v, e: 1, p: 1 };
  const start = Math.max(a.t, b.t - (b.d != null ? b.d : DUR[b.e]));
  if (t <= start) return { a: a.v, b: a.v, e: 0, p: 0, wait: b };
  const p = (t - start) / (b.t - start);
  return { a: a.v, b: b.v, e: EASE[b.e](p), p };
}
function handOf(a, o, sg) {            // arm angles -> hand offset from the shoulder
  const el = a[o] * D2R, az = a[o + 1] * D2R, r = a[o + 2] * REACH, ce = Math.cos(el);
  return [sg * r * ce * Math.cos(az), r * Math.sin(el), r * ce * Math.sin(az)];
}
const dist3 = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
function sweep(a, b, o) {               // how far a hand travels between two keys
  let len = 0, prev = handOf(a, o, 1);
  for (let i = 1; i <= 12; i++) { const h = handOf(lerpArr(a, b, i / 12), o, 1); len += dist3(prev, h); prev = h; }
  return len;
}
const lerpArr = (a, b, e) => a.map((x, i) => x + (b[i] - x) * e);

export function createDancer({ random = Math.random, entrance = false } = {}) {
  let roam = 0, calm = false, pendingCheer = false, forced = null;
  // The entrance: he walks in from off the right edge, waves, then dances.
  const intro = entrance ? ['enter', 'hello'] : [];
  let cur = null, last = '', since = 0, first = true;
  let bounce = 0;
  const pos = [0, 0];                    // where the rig origin stands (world x, z)
  // The current values, so a new phrase starts from wherever he is.
  const now = {
    arms: armKey('down', 'down'), body: B(), yaw: TURN,
    feet: { L: [STANCE * Math.cos(TURN), -STANCE * Math.sin(TURN), 0], R: [-STANCE * Math.cos(TURN), STANCE * Math.sin(TURN), 0] },
  };

  function frontOf(yaw) { return TURN + Math.round((yaw - TURN) / (2 * Math.PI)) * 2 * Math.PI; }

  function compile(def, t0) {
    const front = frontOf(now.yaw);
    const mid = [(now.feet.L[0] + now.feet.R[0]) / 2, (now.feet.L[1] + now.feet.R[1]) / 2];
    const c = Math.cos(front), s = Math.sin(front);
    const world = (x, z) => def.world ? [x, z] : [mid[0] + x * c + z * s, mid[1] - x * s + z * c];
    const tr = {
      arms: [{ t: 0, v: now.arms.slice() }], body: [{ t: 0, v: now.body.slice() }], yaw: [{ t: 0, v: now.yaw }],
      L: [{ t: 0, v: now.feet.L.slice() }], R: [{ t: 0, v: now.feet.R.slice() }],
    };
    // A long sweep gets a little longer to land, so a hand never jumps.
    let prevArms = now.arms;
    for (const [t, L, R, e] of [...(def.arms || [])].sort((a, b) => a[0] - b[0])) {
      const v = armKey(L, R), ease = e || def.ease;
      const far = Math.max(sweep(prevArms, v, 0), sweep(prevArms, v, 6));
      tr.arms.push({ t, v, e: ease, d: Math.max(DUR[ease], 0.3 * far) });
      prevArms = v;
    }
    for (const [t, o, e] of def.body || []) tr.body.push({ t, v: B(o), e: e || 'flow' });
    for (const [t, side, x, z, lift, d] of def.feet || []) {
      const w = world(x, z);
      tr[side].push({ t, v: [w[0], w[1], lift], e: 'flow', d: d != null ? d : 0.45 });
    }
    // The yaw track is kept unwrapped; turns are relative to the front.
    for (const [t, turn, d] of def.yaw || []) tr.yaw.push({ t, v: front + turn, e: 'flow', d });
    for (const k of Object.values(tr)) k.sort((a, b) => a.t - b.t);
    return { t0, beats: def.beats, bounce: def.bounce, ride: def.ride, tr, front, name: def.name };
  }

  function pickNext() {
    if (forced) { const f = forced; forced = null; first = false; return f; }
    if (intro.length) return intro.shift();
    if (pendingCheer) { pendingCheer = false; return 'cheer'; }
    if (first) { first = false; return 'vibe'; }
    // Reduce Motion: the same set, danced on the spot — no strut, no spin.
    if (!calm && roam > 0.35 && since >= 2 + Math.floor(random() * 2)) return 'travel';
    const pool = BAG.filter((b) => b[0] !== last && !(calm && b[0] === 'spin'));
    let r = random() * pool.reduce((a, b) => a + b[1], 0);
    for (const b of pool) { r -= b[1]; if (r <= 0) return b[0]; }
    return pool[0][0];
  }

  function start(name, t0) {
    let def;
    if (name === 'enter') {
      // Start just past the right edge of his stage, facing front, then walk to centre.
      const x0 = roam + 1.8;
      for (const f of [now.feet.L, now.feet.R]) f[0] += x0;
      pos[0] += x0;
      const mid = [(now.feet.L[0] + now.feet.R[0]) / 2, (now.feet.L[1] + now.feet.R[1]) / 2];
      def = travelPhrase(mid, [0, 0.1], frontOf(now.yaw), () => 0.99);   // lands on a point at you
    } else if (name === 'travel') {
      const mid = [(now.feet.L[0] + now.feet.R[0]) / 2, (now.feet.L[1] + now.feet.R[1]) / 2];
      let tx = mid[0];
      for (let i = 0; i < 8 && Math.abs(tx - mid[0]) < Math.min(0.6, roam); i++) tx = (random() * 2 - 1) * roam;
      const tz = -0.45 + random() * 0.7;
      def = travelPhrase(mid, [tx, tz], frontOf(now.yaw), random);
      since = 0;
    } else {
      def = PHRASES[name]();
      if (name !== 'cheer' && name !== 'vibe' && name !== 'hello') since++;
    }
    def.name = name;
    last = name;
    cur = compile(def, t0);
  }

  function update(beat, dt = 1 / 60) {
    if (!cur) start(pickNext(), beat);
    if (beat - cur.t0 >= cur.beats) start(pickNext(), cur.t0 + cur.beats);
    if (beat - cur.t0 >= cur.beats) start(pickNext(), beat);   // after a long pause
    const t = beat - cur.t0, tr = cur.tr;

    // Arms, body, turn.
    const ar = evalTrack(tr.arms, t);
    now.arms = lerpArr(ar.a, ar.b, ar.e);
    const bo = evalTrack(tr.body, t);
    now.body = lerpArr(bo.a, bo.b, bo.e);
    const yw = evalTrack(tr.yaw, t);
    now.yaw = lerp(yw.a, yw.b, yw.e);

    // Feet: planted in the world, lifted in an arc while they step. In the
    // spin they turn with him, a little off the floor.
    for (const s of ['L', 'R']) {
      const f = evalTrack(tr[s], t);
      const x = lerp(f.a[0], f.b[0], f.e), z = lerp(f.a[1], f.b[1], f.e);
      const d = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
      let y = lerp(f.a[2], f.b[2], f.e);
      if (d > 0.03 && f.p > 0 && f.p < 1) y += Math.sin(Math.PI * f.p) * Math.min(0.16, 0.08 + d * 0.15);
      now.feet[s] = [x, z, y];
    }
    if (cur.ride && t > cur.ride[0] && t < cur.ride[1]) {
      const u = Math.sin(Math.PI * (t - cur.ride[0]) / (cur.ride[1] - cur.ride[0]));
      const mid = [(now.feet.L[0] + now.feet.R[0]) / 2, (now.feet.L[1] + now.feet.R[1]) / 2];
      for (const [s, sg] of [['L', 1], ['R', -1]]) {
        const w = 0.24 * sg;
        now.feet[s] = [mid[0] + w * Math.cos(now.yaw), mid[1] - w * Math.sin(now.yaw), 0.04 * u];
      }
    }

    // Where he stands: between his feet, following the steps.
    const mx = (now.feet.L[0] + now.feet.R[0]) / 2, mz = (now.feet.L[1] + now.feet.R[1]) / 2;
    const k = Math.min(1, dt * 7);
    pos[0] += (mx - pos[0]) * k; pos[1] += (mz - pos[1]) * k;

    // The groove under it all: down on every beat, hips rolling side to side,
    // the head nodding a touch late; and a jolt when a hit lands.
    bounce += ((calm ? cur.bounce * 0.5 : cur.bounce) - bounce) * Math.min(1, dt * 3);
    const dip = bounce * (0.5 + 0.5 * Math.cos(2 * Math.PI * beat));
    const nod = bounce * 1.6 * (0.5 + 0.5 * Math.cos(2 * Math.PI * (beat - 0.12)));
    const roll = bounce * 1.1 * Math.sin(Math.PI * beat);
    let pop = 0;
    for (let i = tr.arms.length - 1; i > 0; i--) {
      const kk = tr.arms[i];
      if (kk.t <= t) { if (kk.e === 'hit' || kk.e === 'snap') pop = Math.exp(-(t - kk.t) * 9); break; }
    }

    const [drop, rise, shift, twist, lean, tilt, hy, hp, hr] = now.body;
    // Feet in the rig's frame.
    const c = Math.cos(now.yaw), s = Math.sin(now.yaw);
    const feet = {};
    for (const side of ['L', 'R']) {
      const dx = now.feet[side][0] - pos[0], dz = now.feet[side][1] - pos[1];
      feet[side] = [dx * c - dz * s, 0.02 + now.feet[side][2], dx * s + dz * c];
    }
    // The pelvis, never higher than both legs can reach.
    const px = shift + bounce * 0.6 * Math.sin(Math.PI * beat);
    let py = -drop + rise - dip - pop * 0.02;
    for (const side of ['L', 'R']) {
      const f = feet[side], sg = side === 'L' ? 1 : -1;
      const dx = f[0] - (px + sg * HIP.x), dz = f[2];
      const reach = f[1] + ANKLE_UP + Math.sqrt(Math.max(0, LEG * LEG - dx * dx - dz * dz)) - HIP.y + 0.04;
      py = Math.min(py, reach);
    }

    const arms = {};
    for (const [side, sg, o] of [['L', 1, 0], ['R', -1, 6]]) {
      const a = now.arms;
      arms[side] = { off: handOf(a, o, sg), pole: [sg * a[o + 3], a[o + 4], a[o + 5]] };
    }

    return {
      name: cur.name, t, yaw: now.yaw, pos: pos.slice(),
      pelvis: [px, py, 0, 0, twist * 0.15, roll * 0.9],
      waist: [lean * 0.3, twist * 0.35, -tilt * 0.3 - roll * 0.4],
      chest: [lean * 0.7 + pop * 0.05, twist * 0.65, tilt * 0.75],
      head: [hp + nod, hy, hr],
      feet, arms,
    };
  }

  return {
    update,
    setRoam(r) { roam = Math.max(0, r); },
    setCalm(c) { calm = c; },
    cheer() {
      if (cur && cur.name === 'cheer') return;
      pendingCheer = true;
      if (cur && (cur.name === 'enter' || cur.name === 'hello')) return;   // never cut off the hello: cheer after it
      cur = null;
    },
    play(name) { forced = name; cur = null; },   // tests and debugging
    get phrase() { return cur ? cur.name : null; },
  };
}
