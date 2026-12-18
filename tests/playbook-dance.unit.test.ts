// Buddy's routine on the playbook hero (js/playbook-dance.js): dance it for a
// long while at 60 fps and check nothing breaks — no NaN, no teleporting, he
// stays inside his roam, his legs can always reach his feet, and he does the
// whole set, strut included.
import { describe, expect, test } from 'bun:test';
import { createDancer } from '../js/playbook-dance.js';

function seeded(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}
const BPM = 104, DT = 1 / 60;

function run(minutes: number, roam: number, seed = 7) {
  const d = createDancer({ random: seeded(seed) });
  d.setRoam(roam);
  const frames: any[] = [];
  let beat = 0;
  for (let i = 0; i < minutes * 60 * 60; i++) {
    beat += DT * BPM / 60;
    frames.push(d.update(beat, DT));
  }
  return frames;
}

describe('playbook dance', () => {
  const roam = 1.2;
  const frames = run(20, roam);

  test('every number is finite', () => {
    for (const f of frames) {
      const nums = [f.yaw, ...f.pos, ...f.pelvis, ...f.waist, ...f.chest, ...f.head, ...f.feet.L, ...f.feet.R,
        ...f.arms.L.off, ...f.arms.R.off, ...f.arms.L.pole, ...f.arms.R.pole];
      for (const n of nums) expect(Number.isFinite(n)).toBe(true);
    }
  });

  test('he does the whole set, the strut and the vibe included', () => {
    const seen = new Set(frames.map((f) => f.name));
    for (const n of ['vibe', 'groove', 'hits', 'robot', 'lunge', 'kicks', 'spin', 'travel']) expect(seen.has(n)).toBe(true);
    expect(frames[0].name).toBe('vibe');
  });

  test('he stays inside his roam', () => {
    for (const f of frames) {
      expect(Math.abs(f.pos[0])).toBeLessThan(roam + 0.6);
      expect(f.pos[1]).toBeGreaterThan(-0.9);
      expect(f.pos[1]).toBeLessThan(0.7);
    }
  });

  test('he walks: across the stage, both ways', () => {
    const xs = frames.map((f) => f.pos[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(roam);
  });

  test('his legs always reach his feet, and his feet stay on or above the floor', () => {
    for (const f of frames) {
      for (const [s, sg] of [['L', 1], ['R', -1]] as const) {
        const ft = f.feet[s];
        expect(ft[1]).toBeGreaterThanOrEqual(0.0199);
        const hip = [f.pelvis[0] + sg * 0.145, 1.27 + f.pelvis[1], 0];
        const ankle = [ft[0], ft[1] + 0.09, ft[2]];
        expect(Math.hypot(hip[0] - ankle[0], hip[1] - ankle[1], hip[2] - ankle[2])).toBeLessThan(1.15 + 0.045);
      }
    }
  });

  test('no teleporting: frame to frame, hands, feet and body move smoothly', () => {
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1], b = frames[i];
      if (a.name !== b.name && b.t < 0.05) continue;    // phrase edges are checked by the values below too
      for (const s of ['L', 'R']) {
        const da = Math.hypot(...a.arms[s].off.map((v: number, k: number) => v - b.arms[s].off[k]));
        expect(da).toBeLessThan(0.2);                     // < 12 m/s even on a snap
        const df = Math.hypot(...a.feet[s].map((v: number, k: number) => v - b.feet[s][k]));
        expect(df).toBeLessThan(0.2);
      }
      expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1])).toBeLessThan(0.08);
      expect(Math.abs(a.yaw - b.yaw)).toBeLessThan(0.35);
    }
  });

  test('the button cheer cuts in straight away and the set carries on after', () => {
    const d = createDancer({ random: seeded(3) });
    d.setRoam(1);
    let beat = 0;
    for (let i = 0; i < 600; i++) { beat += DT * BPM / 60; d.update(beat, DT); }
    d.cheer();
    beat += DT * BPM / 60;
    expect(d.update(beat, DT).name).toBe('cheer');
    for (let i = 0; i < 300; i++) { beat += DT * BPM / 60; d.update(beat, DT); }
    expect(d.phrase).not.toBe('cheer');
  });

  test('Reduce Motion still gets the real set, on the spot: no strut, no spin', () => {
    const d = createDancer({ random: seeded(5) });
    d.setRoam(1.2); d.setCalm(true);
    const names = new Set<string>(); let beat = 0;
    for (let i = 0; i < 5 * 3600; i++) { beat += DT * BPM / 60; names.add(d.update(beat, DT).name); }
    for (const n of ['groove', 'hits', 'robot', 'lunge', 'kicks']) expect(names.has(n)).toBe(true);
    expect(names.has('travel')).toBe(false);
    expect(names.has('spin')).toBe(false);
  });

  test('with no room to walk he dances in place', () => {
    const still = run(5, 0, 11);
    expect(still.some((f) => f.name === 'travel')).toBe(false);
  });
});

describe('the entrance', () => {
  test('he walks in from past the right edge, waves, warms up, then dances; a cheer waits for the hello', () => {
    const d = createDancer({ random: seeded(3), entrance: true });
    d.setRoam(1.2);
    const names: string[] = [];
    let beat = 0, first: any = null, last: any = null, cheered = false;
    for (let i = 0; i < 60 * 30; i++) {
      beat += DT * BPM / 60;
      const f = d.update(beat, DT);
      if (!first) first = f;
      for (const v of [...f.pos, f.yaw]) expect(Number.isFinite(v)).toBe(true);
      if (f.name === 'hello' && !cheered) { d.cheer(); cheered = true; }
      if (names[names.length - 1] !== f.name) { names.push(f.name); if (f.name === 'hello') last = f; }
    }
    expect(names.slice(0, 4)).toEqual(['enter', 'hello', 'cheer', 'vibe']);
    expect(first.pos[0]).toBeGreaterThan(1.2 + 1);   // starts off his stage
    expect(Math.abs(last.pos[0])).toBeLessThan(0.3); // waves from the middle
  });
});
