// Buddy at his desk (js/desk-moves.js): let him sit there for twenty minutes
// at 60 fps and check nothing breaks — no NaN, no jumps, hands that always
// reach and never go through the desk, the mug only ever in his hand or on the
// desk, and every bit of business used. Then the visitor: waves, picks and
// pokes at every possible moment.
import { describe, expect, test } from 'bun:test';
import { createDesk, TOP, MUG, WORK, SHOW } from '../js/desk-moves.js';

function seeded(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}
const DT = 1 / 60, STEP = DT * 104 / 60;
const HAND = 0.2, ARM = 0.835;           // wrist to fingertip; shoulder to wrist, straight
const dist = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));

function run(seconds: number, act?: (d: any, i: number) => void, seed = 7, opts = {}) {
  const shown: number[] = [];
  const d = createDesk({ random: seeded(seed), onScreen: (i: number) => shown.push(i), ...opts });
  const frames: any[] = [];
  let beat = 0;
  for (let i = 0; i < seconds * 60; i++) {
    act?.(d, i);
    frames.push(d.update(beat += STEP, DT));
  }
  return { d, frames, shown };
}

// Where his shoulder is, from the seated rig's pivots (js/home/buddy-model.js).
function shoulder(f: any, sg: number) {
  const turn = (v: number[], [rx, ry, rz]: number[]) => {
    let [x, y, z] = v;
    [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
    [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
    return [x, y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
  };
  let p = turn([sg * 0.37, 0.335, 0], [f.chest[0] + 0.04, f.chest[1], f.chest[2]]);
  p = turn([p[0], p[1] + 0.13, p[2]], [f.waist[0] + 0.1, f.waist[1], f.waist[2]]);
  p = turn([p[0], p[1] + 0.12, p[2]], f.pelvis.slice(3));
  return [p[0] + f.pelvis[0], p[1] + 0.6 + f.pelvis[1], p[2] - 0.04 + f.pelvis[2]];
}

function check(frames: any[]) {
  let prev: any = null, worst = { hand: 0, reach: 0, low: 9, mug: 0, body: 0, mon: 0 };
  for (const f of frames) {
    for (const n of [f.monitor, f.eyes.yaw, f.eyes.pitch, ...f.pelvis, ...f.waist, ...f.chest, ...f.head, ...f.mug.pos, ...f.mug.basis.flat(),
      ...['L', 'R'].flatMap((s) => [...f.hands[s].tip, ...f.hands[s].fingers, ...f.hands[s].palm, ...f.hands[s].pole])]) {
      if (!Number.isFinite(n)) throw new Error('not a number in ' + f.name);
    }
    for (const [s, sg] of [['L', 1], ['R', -1]] as const) {
      const h = f.hands[s], l = Math.hypot(...h.fingers);
      expect(l).toBeGreaterThan(0.15);                       // a direction, never a point
      const wrist = h.tip.map((v: number, i: number) => v - h.fingers[i] / l * HAND);
      worst.reach = Math.max(worst.reach, dist(wrist, shoulder(f, sg)));
      worst.low = Math.min(worst.low, h.tip[1], wrist[2] > 0.17 ? wrist[1] : 9);
      if (prev) worst.hand = Math.max(worst.hand, dist(h.tip, prev.hands[s].tip));
    }
    if (prev) {
      worst.mug = Math.max(worst.mug, dist(f.mug.pos, prev.mug.pos));
      worst.mon = Math.max(worst.mon, Math.abs(f.monitor - prev.monitor));
      for (const k of ['pelvis', 'waist', 'chest', 'head']) worst.body = Math.max(worst.body, dist(f[k], prev[k]));
    }
    prev = f;
  }
  return worst;
}
function sound(frames: any[]) {
  const w = check(frames);
  expect(w.hand).toBeLessThan(0.11);          // ~6.5 m/s, half the homepage dance's limit
  expect(w.reach).toBeLessThan(ARM + 0.005);
  expect(w.low).toBeGreaterThan(TOP + 0.005);
  expect(w.mug).toBeLessThan(0.05);
  expect(w.mon).toBeLessThan(0.07);
  expect(w.body).toBeLessThan(0.06);
}

describe('hanging out at the desk', () => {
  const { frames } = run(20 * 60, (d, i) => { if (i === 180) d.greet(); });

  test('twenty minutes: no jumps, hands reach, nothing goes through the desk', () => sound(frames));

  test('he is working, notices you, turns the screen round, and then does it all', () => {
    const names: string[] = [];
    for (const f of frames) if (names.at(-1) !== f.name) names.push(f.name);
    expect(names.slice(0, 4)).toEqual(['work', 'notice', 'turn', 'chill']);
    for (const n of ['drum', 'sip', 'lean', 'jam']) expect(names).toContain(n);
    expect(names.slice(3)).not.toContain('work');
    expect(frames[0].monitor).toBeCloseTo(WORK, 5);
    expect(frames.at(-1).monitor).toBeCloseTo(SHOW, 5);
  });

  test('never frozen: something moves every half second', () => {
    for (let i = 30; i < frames.length; i += 30) {
      const a = frames[i - 30], b = frames[i];
      expect(dist([...a.chest, ...a.head], [...b.chest, ...b.head])).toBeGreaterThan(0.0005);
    }
  });

  test('the mug leaves the desk only in his hand, and goes back where it was', () => {
    const home = [MUG.x, MUG.y, MUG.z];
    let sips = 0, high = 0;
    for (let i = 1; i < frames.length; i++) {
      const f = frames[i];
      if (!f.holding) expect(dist(f.mug.pos, home)).toBeLessThan(0.001);
      if (f.holding !== frames[i - 1].holding) { sips += 0.5; expect(dist(f.mug.pos, home)).toBeLessThan(0.012); }
      high = Math.max(high, f.mug.pos[1]);
    }
    expect(sips).toBeGreaterThan(5);
    expect(high).toBeGreaterThan(TOP + 0.25);
  });
});

describe('you', () => {
  test('a pick shows on his screen, whenever it comes', () => {
    for (let at = 0; at < 60 * 40; at += 37) {
      const { frames, shown } = run(at / 60 + 12, (d, i) => { if (i === 120) d.greet(); if (i === at) d.pick(2); }, 3 + at);
      expect(shown).toEqual([2]);
      sound(frames);
    }
  });

  test('clicking like mad ends on the last one', () => {
    const { frames, shown } = run(30, (d, i) => { if (i > 600 && i < 900 && i % 11 === 0) d.pick(i % 3); });
    let last = 0; for (let i = 601; i < 900; i++) if (i % 11 === 0) last = i % 3;
    expect(shown.at(-1)).toBe(last);
    sound(frames);
  });

  test('a poke gets a wave', () => {
    const { frames } = run(40, (d, i) => { if (i === 60) d.greet(); if (i === 1500) d.hello(); });
    expect(frames.slice(1500, 1800).some((f) => f.name === 'hello')).toBe(true);
    sound(frames);
  });

  test('a poke gets a wave even when the first pick came before he said hi', () => {
    const { frames } = run(60, (d, i) => { if (i === 30) d.pick(1); if (i === 2400) d.hello(); });
    expect(frames.slice(2400, 2700).some((f) => f.name === 'hello')).toBe(true);
  });

  test('his eyes get to you before his head does', () => {
    const { d, frames } = run(20, (x, i) => { if (i === 60) x.greet(); });
    const before = frames.at(-1);
    d.lookAt(0.6, 0);
    let beat = before.beat, eyes = 0, head = 0;
    for (let i = 0; i < 4; i++) { const f = d.update(beat += STEP, DT); eyes = Math.abs(f.eyes.yaw - before.eyes.yaw); head = Math.abs(f.head[1] - before.head[1]); }
    expect(eyes).toBeGreaterThan(head);
  });
});

describe('Reduce Motion', () => {
  test('screen already turned, hands down, and only breath and eyes move', () => {
    const { frames, shown } = run(60, (d, i) => { if (i === 0) d.setCalm(true); if (i === 600) d.pick(1); });
    expect(shown).toEqual([1]);
    for (const f of frames) {
      expect(f.monitor).toBe(SHOW);
      expect(dist(f.hands.L.tip, frames[0].hands.L.tip)).toBe(0);
      expect(dist(f.hands.R.tip, frames[0].hands.R.tip)).toBe(0);
    }
    expect(check(frames).body).toBeLessThan(0.06);
  });
});
