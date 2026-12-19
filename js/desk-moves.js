/* js/desk-moves.js — what Buddy does at his desk (desk.html).
 *
 * He is working when you walk up. He notices you, waves, swings the monitor
 * round to show you, and from then on he hangs out: drums on the desk, sips
 * his coffee, leans back, grooves, taps a key when you pick something.
 *
 * Pure numbers, no three.js, like js/playbook-dance.js: createDesk() keeps the
 * routine and update(beat, dt) says where everything is, in his own frame
 * (metres, x his left, z toward you), for buddy.pose({ grip, dance }):
 *
 *   const d = createDesk({ random, onScreen });
 *   const f = d.update(beat, dt);
 *   f.hands.L/R { tip, fingers, palm, pole }, f.pelvis, f.waist, f.chest, f.head
 *   f.eyes { yaw, pitch }, f.monitor (turn, radians), f.mug { pos, basis }
 *   d.pick(i)            // you chose something: key tap, screen, "there you go"
 *   d.hello()            // you poked him
 *   d.lookAt(yaw, pitch) // where you are
 *   d.setCalm(true)      // Reduce Motion: no routine, he breathes and looks
 *
 * A hand is always on its way to a SPOT, and spots can move (the monitor's
 * edge, the mug), so a hand that holds something stays on it exactly. Changing
 * spot keeps the speed the hand already had and eases the gap out, with a small
 * wind-up before and a small overshoot after. That is also what lets a click
 * cut in at any moment without a jump.
 */

export const TOP = 0.80;                       // desk top
export const MONITOR = { x: 1.08, y: 1.235, z: 0.42, w: 1.0, h: 0.625, front: 0.0592 };
export const MUG = { x: -0.5, y: TOP, z: 0.62, r: 0.043, h: 0.105 };
export const WORK = -1.62, SHOW = -0.36;       // the monitor turned to him, and to you
export const SHOULDER = { x: 0.37, y: 1.185, z: -0.04 }, REACH = 1.045;
const KEY_Y = TOP + 0.037;
const PALM = 0.022;                            // half a hand's thickness, resting

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const jerk = (x) => { x = clamp(x, 0, 1); return x * x * x * (10 + x * (6 * x - 15)); };
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
// The hand's own axes: along the fingers, out of the palm, and across.
const handFrame = (h) => {
  const d = norm(h.fingers), n = norm(add(h.palm, d, -dot(h.palm, d)));
  return [d, n, cross(d, n)];
};

// --- spots ---------------------------------------------------------------------
// Each is (c) => { tip, fingers, palm, pole }: c.beat, c.mon (the monitor's
// turn), c.sg (+1 his left hand, -1 his right). Written for the left hand
// unless it says otherwise; x is mirrored for the right.
const POLE = [0.9, -0.35, -0.6];
const spot = (c, tip, fingers, palm, pole = POLE) => ({
  tip: [tip[0] * c.sg, tip[1], tip[2]], fingers: [fingers[0] * c.sg, fingers[1], fingers[2]],
  palm: [palm[0] * c.sg, palm[1], palm[2]], pole: [pole[0] * c.sg, pole[1], pole[2]],
});
// A pat on the beat: 0 down, 1 up, quick to fall.
const pat = (p) => { p -= Math.floor(p); return Math.pow(Math.sin(Math.PI * p), 0.8) * (1 - 0.35 * p); };

const SPOTS = {
  // On the keys: each hand hops key to key on the eighths, in runs with a breath between.
  type: (c) => {
    const b = c.beat * 2 + (c.sg > 0 ? 0 : 0.5), i = Math.floor(b), p = b - i;
    const run = (k) => hash(Math.floor(k / 6) + (c.sg > 0 ? 9 : 4)) > 0.22 ? 1 : 0;
    const u = smooth(p / 0.6);
    const x = 0.13 + 0.055 * (2 * (hash(i - 1) * (1 - u) + hash(i) * u) - 1);
    const z = 0.515 + 0.03 * (2 * (hash(i + 60) * (1 - u) + hash(i + 61) * u) - 1);
    const live = run(i - 1) * (1 - u) + run(i) * u;
    const up = 0.012 + 0.03 * live * Math.sin(Math.PI * p) ** 2;
    return spot(c, [x, KEY_Y + up, z], [-0.1, -0.62 + up * 4, 0.78], [0, -1, -0.5]);
  },
  // Hovering over one key, then (c.press) down on it.
  key: (c) => spot(c, [0.09, KEY_Y + 0.055 * (1 - c.press) + 0.004, 0.5], [-0.12, -0.62, 0.78], [0, -1, -0.5]),
  // Flat on the desk either side of the keyboard.
  rest: (c) => spot(c, [0.33, TOP + PALM, 0.5], [-0.5, -0.1, 0.86], [0, -1, -0.1], [0.75, -0.9, -0.5]),
  // Hands drawn back to his edge of the desk, for leaning back.
  slouch: (c) => spot(c, [0.27, TOP + PALM, 0.37], [-0.6, -0.1, 0.8], [0, -1, -0.1], [0.85, -0.8, -0.5]),
  // Drumming on the desk: left on the one, right on the and, a fill every other bar.
  drum: (c) => {
    const bar = ((c.beat % 8) + 8) % 8, fill = bar >= 6;
    const p = fill ? bar * 2 + (c.sg > 0 ? 0 : 0.5) : bar + (c.sg > 0 ? 0 : 0.5);
    const up = pat(p) * (fill ? 0.07 : 0.11);
    return spot(c, [0.34, TOP + PALM + up, 0.49], [-0.4, -0.12 + up * 4, 0.9], [0, -1, -0.1 + up * 2], [0.75, -0.9, -0.5]);
  },
  // Holding the monitor's near edge: palm on its back, the panel in his grip.
  edge: (c) => {
    const u = [Math.cos(c.mon), 0, -Math.sin(c.mon)], n = [Math.sin(c.mon), 0, Math.cos(c.mon)];
    const at = (a, y, f) => [MONITOR.x + u[0] * a + n[0] * f, y, MONITOR.z + u[2] * a + n[2] * f];
    return { tip: at(-MONITOR.w / 2 + 0.075, 1.13, -0.012), fingers: add(add(u, n, 0.12), [0, 0.25, 0]), palm: n, pole: [0.75, -0.9, -0.5] };
  },
  // "There you go": an open hand toward the screen, palm up to you.
  present: (c) => {
    const beat = Math.sin(c.beat * Math.PI) * 0.008;
    return spot(c, [0.55, 1.06 + beat, 0.5], [0.78, 0.18, 0.5], [-0.35, 0.75, 0.7], [0.7, -1, -0.3]);
  },
  // Hello. The hand is up beside his head and wags once a beat.
  wave: (c) => {
    const s = Math.sin(c.beat * Math.PI * 2);
    return spot(c, [0.64 + 0.1 * s, 1.63 - 0.03 * s * s, 0.22], [0.16 + 0.42 * s, 1, 0.05], [0, 0, 1], [0.9, -1.1, 0.15]);
  },
  // Round the mug, from outside, and the trip up to his visor and back.
  mug: (c) => {
    const s = smooth(c.sip), home = [MUG.x - MUG.r - PALM, TOP + 0.062, MUG.z + 0.035];
    const top = [-0.085, 1.3, 0.37];
    const tip = add(home, add(top, home, -1), s);
    tip[1] += 0.05 * Math.sin(Math.PI * s);
    // Tipped back as it arrives: the cup's lip comes to him.
    const tilt = 0.75 * smooth((c.sip - 0.7) / 0.3);
    return { tip, fingers: [0.1 + 0.35 * s, 0.02 + Math.sin(tilt) * 0.95, Math.cos(tilt)], palm: [1, 0, -0.1 - 0.3 * s], pole: [-0.95, -0.55, -0.35] };
  },
  // The seated groove: fists going up and down in front, one then the other.
  pump: (c) => {
    const s = 0.5 - 0.5 * Math.cos(c.beat * Math.PI + (c.sg > 0 ? 0 : Math.PI));
    return spot(c, [0.4 - 0.05 * s, 1.1 + 0.34 * s, 0.42 + 0.05 * s], [-0.15, 0.95, 0.35], [-0.9, 0, -0.35], [0.9, -1, -0.2]);
  },
  // Both arms up: yes.
  up: (c) => spot(c, [0.62, 1.86, 0.2], [0.25, 1, 0.1], [0, 0, 1], [1, -0.7, 0.1]),
};

// --- body shapes ------------------------------------------------------------------
// lean (+ toward you), twist (+ to his left), tilt (+ to his right), shift x,
// rise, head pitch (+ down), head roll.
const BODY = {
  work: [0.06, 0.1, 0, 0.0, 0, 0.02, 0],
  sit: [0, 0, 0, 0, 0, -0.1, 0],
  perk: [-0.07, -0.03, 0, 0, 0.018, -0.2, 0.06],
  hi: [-0.02, 0.08, -0.05, 0, 0.01, -0.14, -0.1],
  reach: [0.07, 0.34, -0.1, 0.03, 0, -0.04, 0],
  haul: [-0.04, 0.05, 0.1, -0.05, 0, -0.06, 0.06],
  show: [0.02, 0.1, -0.03, -0.01, 0, -0.12, 0.05],
  back: [-0.27, 0, 0.03, 0, -0.01, -0.2, 0.05],
  tap: [0.09, -0.04, 0.02, 0, -0.004, 0.06, 0],
  sip: [-0.06, 0.04, 0, 0, 0, -0.16, 0],
  ahh: [-0.1, 0, 0, 0, 0.006, -0.26, 0.07],
  jam: [0.03, 0, 0, 0, 0, -0.04, 0],
  yes: [-0.06, 0, 0, 0, 0.02, -0.3, 0],
};

// --- the routine --------------------------------------------------------------------
// beats, and cues: [count, { L, R (a spot), body, gaze, mon, dur, ... }]. dur is how
// long a move takes in beats; os its overshoot; groove how hard he nods.
// Eyes go at the count they're told; the head and then the chest follow on their own.
const G = { you: 'you', screen: 'screen', keys: 'keys', mug: 'mug', away: 'away' };
const CLIPS = {
  work: () => ({ beats: 4, cues: [[0, { L: 'type', R: 'type', body: 'work', gaze: G.screen, groove: 0.75 }]] }),
  // He clocks you, sits up, waves.
  notice: () => ({
    beats: 8, cues: [
      [0, { gaze: G.you, groove: 0.15 }],
      [0.35, { body: 'perk', dur: 0.9, os: 0.1, L: 'rest', R: 'rest', hand: 1 }],
      [2, { R: 'wave', hand: 1.1, lift: [-0.05, 0, 0.1], body: 'hi', dur: 1.1, groove: 0.5 }],
      [6.2, { R: 'rest', hand: 1.5, lift: [-0.06, 0, 0.1], body: 'sit', dur: 1.4 }],
    ],
  }),
  // "Come look": out to the monitor's edge, a breath, and round it comes.
  turn: () => ({
    beats: 8, cues: [
      [0, { gaze: G.screen, groove: 0.2 }],
      [0.25, { L: 'edge', hand: 1.6, lift: [0, 0.03, -0.06], body: 'reach', dur: 1.5 }],
      [2.3, { mon: SHOW, turn: 2.4, body: 'haul', dur: 2.2, os: 0.05 }],
      [3.7, { gaze: G.you }],
      [5, { body: 'show', dur: 1.4, groove: 0.5 }],
      [5.3, { L: 'present', hand: 1.4, lift: [-0.12, -0.02, 0.06], os: 0.09 }],
      [5.4, { gaze: G.screen }], [6.6, { gaze: G.you }],
    ],
  }),
  // You picked something.
  pick: () => ({
    beats: 8, cues: [
      [0, { gaze: G.keys, groove: 0.1, R: 'key', hand: 0.7, lift: [0, 0.07, 0], L: 'rest', body: 'tap', dur: 0.7, os: 0.06 }],
      [0.95, { press: 1 }], [1.1, { screen: true }], [1.35, { press: 0 }],
      [1.3, { gaze: G.screen }],
      [1.6, { body: 'show', dur: 1.1, os: 0.08, groove: 0.6 }],
      [1.7, { L: 'present', hand: 1.2, lift: [-0.04, 0.06, 0.04], os: 0.1 }],
      [2.2, { R: 'rest', hand: 1, lift: [0, 0.05, 0] }],
      [3, { gaze: G.you }], [5.2, { gaze: G.screen }], [6.4, { gaze: G.you }],
    ],
  }),
  // Hanging out.
  chill: () => ({
    beats: 8, cues: [
      [0, { L: 'rest', R: 'rest', hand: 1.4, lift: [0, 0.05, 0], body: 'sit', dur: 1.6, gaze: G.you, groove: 0.6 }],
      [4, { gaze: G.screen }], [5.6, { gaze: G.you }],
    ],
  }),
  drum: () => ({
    beats: 16, cues: [
      [0, { L: 'drum', R: 'drum', hand: 1.2, lift: [0, 0.05, 0], body: 'jam', dur: 1.2, gaze: G.you, groove: 1 }],
      [5, { gaze: G.keys }], [8, { gaze: G.you }], [12, { gaze: G.away }], [13.8, { gaze: G.you }],
    ],
  }),
  lean: () => ({
    beats: 12, cues: [
      [0, { L: 'slouch', R: 'slouch', hand: 2.4, lift: [0, 0.02, 0], groove: 0.3 }],
      [0.4, { body: 'back', dur: 2.2, gaze: G.you }], [3, { gaze: G.away }], [5, { gaze: G.screen }], [7, { gaze: G.you, groove: 0.5 }],
      [10, { L: 'rest', R: 'rest', hand: 1.7, lift: [0, 0.03, 0], body: 'sit', dur: 1.8 }],
    ],
  }),
  sip: () => ({
    beats: 16, cues: [
      [0, { L: 'rest', hand: 1.3, gaze: G.mug, groove: 0.15, body: 'sit', dur: 1.2 }],
      [0.4, { R: 'mug', hand: 1.8, lift: [-0.13, 0.11, -0.05] }],
      [2.8, { hold: true, sip: 1, sipDur: 2.4 }],
      [3.2, { body: 'sip', dur: 2 }], [3.6, { gaze: G.you }],
      [7.6, { sip: 0, sipDur: 2.6, body: 'ahh', dur: 1.2 }],
      [9.6, { gaze: G.mug, body: 'sit', dur: 1.4 }],
      [10.5, { hold: false, groove: 0.5 }],
      [10.8, { R: 'rest', hand: 1.8, lift: [-0.13, 0.11, -0.05], gaze: G.you }],
      [14, { gaze: G.screen }], [15.2, { gaze: G.you }],
    ],
  }),
  // The dancer's still in there.
  jam: () => ({
    beats: 16, cues: [
      [0, { L: 'pump', R: 'pump', hand: 1.4, lift: [0, 0.04, 0.08], body: 'jam', dur: 1, gaze: G.you, groove: 1, sway: 1 }],
      [12, { L: 'up', R: 'up', hand: 0.9, os: 0.1, lift: [0.05, 0, 0.08], body: 'yes', dur: 0.9, sway: 0 }],
      [13.6, { L: 'rest', R: 'rest', hand: 1.8, lift: [0.1, 0, 0.14], body: 'sit', dur: 1.8, groove: 0.5 }],
    ],
  }),
  // You poked him.
  hello: () => ({
    beats: 6, cues: [
      [0, { gaze: G.you, L: 'rest', groove: 0.4 }],
      [0.1, { R: 'wave', hand: 1.1, lift: [-0.05, 0, 0.1], body: 'hi', dur: 1, os: 0.1 }],
      [4.4, { R: 'rest', hand: 1.5, lift: [-0.06, 0, 0.1], body: 'sit', dur: 1.4 }],
    ],
  }),
};
const BAG = [['drum', 3], ['jam', 2], ['sip', 2], ['lean', 2]];

// A value on its way somewhere. `goal(c)` may move; the gap between where it was
// and where it's going is eased out over `dur` beats, starting at the speed it had.
function track(goal, size) {
  return { goal, off: new Array(size).fill(0), vel: new Array(size).fill(0), t0: -1e9, dur: 1, os: 0, wind: 0, lift: null, now: null, prev: null, speed: new Array(size).fill(0) };
}
function evaluate(tr, c) {
  const g = tr.goal(c), p = clamp((c.beat - tr.t0) / tr.dur, 0, 1);
  if (p >= 1) return g;
  // Wind-up (a little the wrong way), the move, a little past it, settle.
  const over = p > 0.55 ? tr.os * Math.sin(Math.PI * (p - 0.55) / 0.45) ** 2 : 0;
  const wind = p < 0.3 ? tr.wind * Math.sin(Math.PI * p / 0.3) ** 2 : 0;
  const k = 1 - jerk(p / 0.78) - over + wind, v = p * (1 - p) ** 3 * tr.dur;
  const lift = tr.lift ? 4 * (p / 0.85 < 1 ? Math.sin(Math.PI * p / 0.85) ** 2 : 0) / 4 : 0;
  const land = k + over;                     // downward, it lands without going past
  return g.map((x, i) => x + tr.off[i] * (i === 1 && tr.off[i] > 0 ? land : k) + tr.vel[i] * v + (tr.lift && i < 3 ? tr.lift[i] * lift : 0));
}
function send(tr, goal, c, { dur = 1, os = 0.04, wind = 0.03, lift = null } = {}) {
  const here = tr.now || goal(c), next = goal(c), soon = goal({ ...c, beat: c.beat + 0.01 });
  tr.off = here.map((x, i) => x - next[i]);
  tr.vel = tr.speed.map((v, i) => v - (soon[i] - next[i]) / 0.01);
  Object.assign(tr, { goal, t0: c.beat, dur, os, wind, lift });
}

export function createDesk({ random = Math.random, onScreen = () => {}, entrance = true } = {}) {
  const c = { beat: 0, mon: entrance ? WORK : SHOW, press: 0, sip: 0 };
  const flat = (h) => [...h.tip, ...h.fingers, ...h.palm, ...h.pole];
  const handGoal = (name, sg) => (x) => flat(SPOTS[name]({ ...x, sg }));
  const first = entrance ? 'type' : 'rest';
  const T = {
    L: track(handGoal(first, 1), 12), R: track(handGoal(first, -1), 12),
    body: track(() => BODY[entrance ? 'work' : 'sit'], 7),
    mon: track(() => [entrance ? WORK : SHOW], 1),
    press: track(() => [0], 1), sip: track(() => [0], 1),
    groove: track(() => [entrance ? 0.75 : 0.5], 1), sway: track(() => [0], 1),
  };
  const at = { L: first, R: first };
  const you = { yaw: 0, pitch: 0 };
  let gaze = entrance ? G.screen : G.you;
  // eyes, then head, then chest: each one further behind.
  const eyes = [0, 0], head = [0, 0, 0, 0], chest = [0, 0, 0, 0];
  let holding = false, calm = false, wanted = null, lastIdle = '', settled = !entrance, time = 0;
  let clip = null, clipAt = 0, cue = 0, name = '', queue = [], primed = false;

  // The mug in the hand's own axes, taken from how he picks it up.
  const grab = SPOTS.mug({ ...c, sip: 0, sg: -1 });
  const gF = handFrame(grab), gOff = add([MUG.x, MUG.y, MUG.z], grab.tip, -1);
  const local = (v, F) => [dot(v, F[0]), dot(v, F[1]), dot(v, F[2])];
  const out = (v, F) => add(add(F[0].map((x) => x * v[0]), F[1], v[1]), F[2], v[2]);
  const mugAt = local(gOff, gF), mugAxes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((a) => local(a, gF));

  function gazeAt() {
    if (gaze === G.you) return [you.yaw, you.pitch + 0.04];
    if (gaze === G.screen) return c.mon < -1 ? [0.78, -0.05] : [0.74, -0.05];
    if (gaze === G.keys) return [0, -0.62];
    if (gaze === G.mug) return [-0.55, -0.5];
    return [-0.5, 0.2];                                  // off into the room
  }
  function play(n, beat) { name = n; clip = CLIPS[n](); clipAt = beat; cue = 0; clip.cues.sort((a, b) => a[0] - b[0]); }
  function nextIdle() {
    const bag = BAG.filter(([n]) => n !== lastIdle), sum = bag.reduce((s, [, w]) => s + w, 0);
    let r = random() * sum;
    for (const [n, w] of bag) if ((r -= w) <= 0) return n;
    return bag[0][0];
  }
  function after() {
    if (name === 'work') return queue.shift() || 'work';
    if (queue.length) return queue.shift();
    if (name === 'turn') { settled = true; }
    // A quiet stretch between the bigger things, so it never turns into a show.
    if (name !== 'chill') return 'chill';
    if (random() < 0.35) return 'chill';
    return (lastIdle = nextIdle());
  }
  function go(which, spotName, k) {
    if (at[which] === spotName) return;
    at[which] = spotName;
    send(T[which], handGoal(spotName, which === 'L' ? 1 : -1), c, {
      dur: k.hand || 1.2, os: k.os === undefined ? 0.04 : k.os,
      lift: k.lift ? [k.lift[0] * (which === 'L' ? 1 : k.lift[0] < 0 && spotName !== 'present' ? 1 : -1), k.lift[1], k.lift[2]] : null,
    });
  }
  function apply(k) {
    if (k.L) go('L', k.L, k);
    if (k.R) go('R', k.R, k);
    if (k.body) { const b = BODY[k.body]; send(T.body, () => b, c, { dur: k.dur || 1.2, os: k.os === undefined ? 0.05 : k.os, wind: 0.04 }); }
    if (k.gaze) gaze = k.gaze;
    if (k.mon !== undefined) send(T.mon, () => [k.mon], c, { dur: k.turn || 2, os: 0.025, wind: 0.015 });
    if (k.press !== undefined) send(T.press, () => [k.press], c, { dur: 0.22, os: 0, wind: 0 });
    if (k.sip !== undefined) send(T.sip, () => [k.sip], c, { dur: k.sipDur || 2, os: 0, wind: 0 });
    if (k.hold !== undefined) holding = k.hold;
    if (k.groove !== undefined) send(T.groove, () => [k.groove], c, { dur: 1.5, os: 0, wind: 0 });
    if (k.sway !== undefined) send(T.sway, () => [k.sway], c, { dur: 1.5, os: 0, wind: 0 });
    if (k.screen && wanted !== null) { onScreen(wanted); wanted = null; }
  }

  function update(beat, dt) {
    const step = Math.max(1e-6, beat - c.beat);
    c.beat = beat; time += dt;
    primed = true;
    if (!clip && !calm) play(entrance ? 'work' : 'chill', beat);
    if (calm) {
      if (wanted !== null) { onScreen(wanted); wanted = null; gaze = G.screen; clipAt = beat; }
      if (gaze !== G.you && beat - clipAt > 3) gaze = G.you;
    } else {
      // Anything he's holding goes down before he does something else.
      if (beat - clipAt >= clip.beats) play(after(), beat);
      while (cue < clip.cues.length && beat - clipAt >= clip.cues[cue][0]) apply(clip.cues[cue++][1]);
    }

    const run = (tr) => {
      const v = evaluate(tr, c);
      if (tr.now) tr.speed = v.map((x, i) => (x - tr.now[i]) / step);
      return (tr.now = v);
    };
    c.mon = run(T.mon)[0]; c.press = run(T.press)[0]; c.sip = run(T.sip)[0];
    const groove = run(T.groove)[0] * (calm ? 0 : 1), sway = run(T.sway)[0];
    const b = run(T.body);
    // Coming down on the desk, the desk stops it: no overshoot through the wood.
    const hand = (s) => { const h = run(T[s]); h[1] = Math.max(h[1], TOP + PALM - 0.002); return { tip: h.slice(0, 3), fingers: h.slice(3, 6), palm: h.slice(6, 9), pole: h.slice(9, 12) }; };
    const hands = { L: hand('L'), R: hand('R') };

    // Eyes, head, chest, one after the other.
    const g = gazeAt(), ease = (k) => 1 - Math.exp(-dt * k);
    for (let i = 0; i < 2; i++) {
      eyes[i] += (g[i] - eyes[i]) * ease(16);
      head[i + 2] += (g[i] - head[i + 2]) * ease(9); head[i] += (head[i + 2] - head[i]) * ease(9);
      chest[i + 2] += (g[i] - chest[i + 2]) * ease(4.5); chest[i] += (chest[i + 2] - chest[i]) * ease(4.5);
    }

    // Always alive: the breath, and a nod that drops on the beat.
    const breath = Math.sin(time * 1.5), bp = beat - Math.floor(beat);
    const nod = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * bp), 2) * groove;
    const side = Math.sin(beat * Math.PI) * sway, lazy = Math.sin(beat * Math.PI / 2) * groove;
    const [lean, twist, tilt, shift, rise, hp, hr] = b;
    const f = {
      name, beat, hands, monitor: c.mon, holding,
      pelvis: [shift + side * 0.035, rise * 0.4 - nod * 0.006 - Math.abs(side) * 0.004, 0, 0, twist * 0.12, side * 0.03],
      waist: [lean * 0.6 + nod * 0.012, twist * 0.3 + chest[0] * 0.1, tilt * 0.5 - side * 0.05],
      chest: [lean * 0.4 - breath * 0.008 + nod * 0.022 - chest[1] * 0.1, twist * 0.58 + chest[0] * 0.2 + side * 0.06, tilt * 0.5 - side * 0.05 + lazy * 0.012],
      head: [hp + nod * 0.085 - head[1] * 0.72 - lean * 0.5 + breath * 0.005, head[0] * 0.66 - twist * 0.7, hr - tilt * 0.6 + side * 0.07 + lazy * 0.035],
      eyes: { yaw: eyes[0] - head[0] * 0.8 + you.yaw * 0.25, pitch: eyes[1] - head[1] * 0.75 },
      mug: { pos: [MUG.x, MUG.y, MUG.z], basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] },
    };
    if (holding) {
      const F = handFrame(hands.R);
      f.mug.pos = add(hands.R.tip, out(mugAt, F));
      f.mug.basis = mugAxes.map((a) => out(a, F));
    }
    return f;
  }

  // With the mug in his hand he puts it down first; otherwise he's straight on it.
  function cut(n) {
    if (calm) return;
    if (holding) { if (!queue.includes(n)) queue = [n]; if (name !== 'putdown') play('putdown', c.beat); return; }
    queue = []; play(n, c.beat);
  }
  CLIPS.putdown = CLIPS.putdown || (() => ({
    beats: 2.9, cues: [[0, { sip: 0, sipDur: 1.8, body: 'sit', dur: 1.4, gaze: G.mug }], [1.95, { hold: false }],
      [2, { R: 'rest', hand: 1.1, lift: [-0.13, 0.11, -0.05] }]],
  }));

  return {
    update,
    get name() { return name; },
    get settled() { return settled; },
    greet() { if (name === 'work' && !calm) { queue = ['notice', 'turn']; clip.beats = Math.min(clip.beats, 0); } },
    pick(i) {
      wanted = i;
      if (calm) return;
      // Still at work, or halfway through turning it round: skip ahead, then show it.
      if (c.mon < SHOW - 0.05) {
        if (name === 'turn') queue = ['pick'];
        else { play('turn', c.beat); queue = ['pick']; }
      } else cut('pick');
    },
    hello() { if (settled && name !== 'pick' && name !== 'hello') cut('hello'); },
    play(n) { cut(n); },
    lookAt(yaw, pitch) { you.yaw = clamp(yaw, -0.7, 0.7); you.pitch = clamp(pitch, -0.35, 0.3); },
    setCalm(on) {
      if (on === calm) return;
      calm = on;
      if (!on) { if (primed) play('chill', c.beat); return; }
      holding = false; settled = true; queue = []; name = 'calm'; gaze = G.you;
      const still = [['L', handGoal('rest', 1)], ['R', handGoal('rest', -1)], ['body', () => BODY.sit], ['mon', () => [SHOW]], ['press', () => [0]], ['sip', () => [0]], ['sway', () => [0]]];
      for (const [k, goal] of still) { T[k].goal = goal; T[k].t0 = -1e9; }
      at.L = at.R = 'rest';
    },
  };
}
