/* js/home/hero-buddy.js — the hero is Buddy, live.
 *
 * CSS paints the poster first (brand/hero/buddy-*.webp), at exactly the spot
 * this scene puts him: both read --hx, --hy and --hk from .hero-stage (see
 * css/home.css), and the camera never tilts and never moves closer, so a
 * still and a frame of the scene are the same picture at any screen size.
 * He stands at a console, hands on it: the line the work runs along
 * (js/home/hero-system.js). When the first frame is drawn the canvas fades
 * in over the poster and he goes to work: each card that reaches him he
 * catches with his right hand (screen left), passes across, and sends out
 * with his left, his eyes on it the whole way, his lights pulsing as he
 * takes it; then a glance at the headline. That is over in under five
 * seconds. After it he moves only when the visitor does: moving the pointer
 * or scrolling runs more work through his hands, he looks at the pointer or
 * a tap, at the button when it is hovered or focused, and down at the page
 * as it scrolls. Nothing loops on its own, and the loop stops whenever he
 * has settled.
 *
 * Imported only when the head set html.hero3d (WebGL2, motion allowed, no
 * Save-Data, no nb_gl=off cookie), and only after the load event, so none of
 * these bytes compete with the first paint. Anything that fails leaves the
 * poster, which is the same picture.
 *
 * Test hooks: ?hero=still draws the poster pose once and stops; ?hero=poster
 * draws only the poster window, transparent, at ?ppm= pixels per metre, for
 * scripts/hero-poster.mjs. window.NB_HERO = { ready, state, frames, poster }.
 */
import * as T from '/js/vendor/three/three-home.min.js';
import { loadBuddy } from './buddy-model.js';

const q = new URLSearchParams(location.search);
const MODE = q.get('hero');                        // 'still' | 'poster' | null
const hero = document.querySelector('.hero');
const stage = document.querySelector('.hero-stage');
let resolveReady;
const api = window.NB_HERO = { ready: new Promise((r) => (resolveReady = r)), state: 'loading', frames: 0, poster: null };
if (!hero || !stage) throw new Error('hero-buddy: missing .hero or .hero-stage');

// --- the camera contract (css/home.css holds the same numbers) ---------------
// The camera sits DIST metres in front of him, low, at CAM_Y (about his
// knees, as the artist shot him, so he stands over you), and looks straight
// down -Z; the frame is shifted so his chest, at YC, still lands where
// --hy says. --hk is pixels per metre on the plane he stands in (z = 0) as a
// share of the stage height, --hx/--hy put his chest on the stage. WINDOW is
// the poster's rectangle in metres (origin between his feet). GAZE is how far
// in front of him he takes the glass to be when he looks at the pointer.
const DIST = 4.6, CAM_Y = 0.7, YC = 1.35, GAZE = 7;
const WINDOW = { x0: -1.1, x1: 1.1, y0: -0.05, y1: 2.4 };
const HEAD_Y = 2.14;                                   // his eyes, measured

const canvas = document.createElement('canvas');
canvas.className = 'hero-canvas';
canvas.setAttribute('aria-hidden', 'true');
stage.appendChild(canvas);

// A browser can say it has WebGL2 and still refuse a context (a blocked GPU,
// too many tabs). Asking for it here first, quietly, keeps three.js from
// logging an error; start() below then gives up and the picture stays.
let renderer = null;
try {
  const opts = { alpha: true, antialias: true, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: MODE === 'poster' };
  const gl = canvas.getContext('webgl2', opts);
  if (!gl) throw new Error('no WebGL2 context');
  renderer = new T.WebGLRenderer({ canvas, context: gl, ...opts });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
} catch { renderer = null; }

const scene = new T.Scene();
const camera = new T.PerspectiveCamera(20, 1, 0.1, 40);

// Light, matched to the artist's renders: a soft white studio. A broad key
// from the front, high and a little to his left, a warm bounce from below so
// the undersides (which the low camera sees) stay readable, and two quiet
// rims that cut him out of the dark page.
scene.add(new T.HemisphereLight(0xeef0f6, 0x4a4446, 0.6));
const key = new T.DirectionalLight(0xfffaf2, 2.9);
key.position.set(1.6, 3.4, 4.6);
scene.add(key);
const rimV = new T.DirectionalLight(0xb7adff, 1.3);
rimV.position.set(-3.2, 2.6, -2.6);
scene.add(rimV);
const rimB = new T.DirectionalLight(0xc4d4fa, 1.0);
rimB.position.set(3.4, 1.4, -2.8);
scene.add(rimB);
const fill = new T.DirectionalLight(0xfff4ea, 0.6);
fill.position.set(-2.4, 0.4, 3);
scene.add(fill);

// The artist's armour is painted, not plastic: a fine speckle and a softer
// mottle in every plate. Value noise on each part's own coordinates, so the
// paint rides with him instead of swimming as he moves.
const GRAIN = /armor|joint_dark|trim/;
function paint(o) {
  const m = o.material;
  if (!m || !GRAIN.test(m.name) || !o.geometry.attributes.position) return;
  const pos = o.geometry.attributes.position, n = pos.count, a = new Float32Array(n * 3), v = new T.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).multiply(o.scale).applyQuaternion(o.quaternion).add(o.position);
    a[i * 3] = v.x; a[i * 3 + 1] = v.y; a[i * 3 + 2] = v.z;
  }
  o.geometry = o.geometry.clone();
  o.geometry.setAttribute('grainPos', new T.BufferAttribute(a, 3));
  if (m.userData.painted) return;
  m.userData.painted = true;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 grainPos;\nvarying vec3 vGrain;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrain = grainPos;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vGrain;
float gHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gHash(i), gHash(i + vec3(1,0,0)), f.x), mix(gHash(i + vec3(0,1,0)), gHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(gHash(i + vec3(0,0,1)), gHash(i + vec3(1,0,1)), f.x), mix(gHash(i + vec3(0,1,1)), gHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= 0.8 + 0.22 * gNoise(vGrain * 260.0) + 0.16 * gNoise(vGrain * 24.0);`);
  };
  m.needsUpdate = true;
}

let buddy = null, eyes = null, eyeHome = null, eyeScaleY = 1;
const glows = [];                                  // [material, base intensity]

// --- layout --------------------------------------------------------------------
let L = { w: 1, h: 1, ax: 0.5, ay: 0.5, ppm: 1, headX: 0, headY: 0 };
function cssNum(name, fallback) {
  const v = parseFloat(getComputedStyle(stage).getPropertyValue(name));
  return Number.isFinite(v) ? v : fallback;
}
function layout() {
  const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
  const ax = cssNum('--hx', 0.5), ay = cssNum('--hy', 0.5), k = cssNum('--hk', 0.4);
  const ppm = k * h;
  camera.fov = 2 * Math.atan(1 / (2 * DIST * k)) * 180 / Math.PI;
  camera.aspect = w / h;
  camera.position.set(0, CAM_Y, DIST);
  camera.lookAt(0, CAM_Y, 0);
  camera.setViewOffset(w, h, (0.5 - ax) * w, (0.5 - ay) * h - (YC - CAM_Y) * ppm, w, h);
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, w < 700 ? 2 : 1.75));
  renderer.setSize(w, h, false);
  L = { w, h, ax, ay, ppm, headX: ax * w, headY: ay * h - (HEAD_Y - YC) * ppm };
}
function posterLayout(ppm) {
  // Only the poster window, at ppm pixels per metre, from the same camera.
  const fh = 1000, fov = 2 * Math.atan(fh / (2 * DIST * ppm)) * 180 / Math.PI;
  const ww = Math.round((WINDOW.x1 - WINDOW.x0) * ppm), wh = Math.round((WINDOW.y1 - WINDOW.y0) * ppm);
  const fw = ww * 4;
  camera.fov = fov;
  camera.aspect = fw / fh;
  camera.position.set(0, CAM_Y, DIST);
  camera.lookAt(0, CAM_Y, 0);
  camera.setViewOffset(fw, fh, fw / 2 + WINDOW.x0 * ppm, fh / 2 - (WINDOW.y1 - CAM_Y) * ppm, ww, wh);
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(1);
  renderer.setSize(ww, wh, false);
  canvas.style.width = ww + 'px';
  canvas.style.height = wh + 'px';
}

// Where a point on the page is, as a look for him: the point sits on the
// glass, GAZE in front of him, and he turns toward it a little more than a
// person would, so the turn reads from across the room.
const GAIN = 1.7;
function lookAt(x, y) {
  const r = stage.getBoundingClientRect();
  const dx = (x - r.left - L.headX) / L.ppm, dy = (y - r.top - L.headY) / L.ppm;
  return {
    yaw: clamp(Math.atan2(dx, GAZE) * GAIN, -0.75, 0.75),
    pitch: clamp(Math.atan2(-dy, GAZE) * GAIN, -0.42, 0.38),
  };
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const span = (t, a, b) => ease((t - a) / (b - a));

// --- state -------------------------------------------------------------------------
const cur = { yaw: 0, pitch: 0, wave: 0, happy: 0, glow: 0, eyeX: 0, eyeY: 0 };
let waveT = 0, introStart = -1, blinkStart = -1, introBlinks = 0;
let pointer = null, pointerAt = 0, hot = false, scrollDown = 0;
const INTRO = 4.6;

function headline() {
  const h1 = hero.querySelector('h1');
  if (!h1) return { yaw: 0, pitch: 0 };
  const b = h1.getBoundingClientRect();
  return lookAt(b.left + b.width * 0.45, b.top + b.height * 0.5);
}
let glance = { yaw: 0, pitch: 0 };
// His lights answer each card he takes (js/home/hero-system.js).
let pulse = 0;

// --- the work: one move per card ------------------------------------------------
// A card arrives (nb:handled) and he catches it with his right hand out to
// the side it comes from, draws it in, and his left hand sends it out the
// other side, a little higher or lower for the lane it leaves on. His eyes
// follow it across. Targets are in rig metres, eased so a card arriving
// mid-move blends into the next instead of snapping.
const MOVE = 0.62;                                     // seconds per card
let moveAt = -1, moveKind = 1;
const hand = { L: null, R: null };
function workTarget(now) {
  const c = buddy.CONSOLE;
  const g = moveAt < 0 ? 9 : (now - moveAt) / 1000 / MOVE;
  const reach = span(g, 0, 0.28) * (1 - span(g, 0.32, 0.62));
  const pull = span(g, 0.32, 0.62) * (1 - span(g, 0.7, 1.05));
  const send = span(g, 0.5, 0.82) * (1 - span(g, 0.86, 1.25));
  const lift = (1 - moveKind) * 0.09;                  // lane 0 sits highest
  const R = new T.Vector3(-c.x - reach * 0.3 + pull * 0.2, c.y + reach * 0.1 - pull * 0.02, c.z + reach * 0.16);
  const Lh = new T.Vector3(c.x - pull * 0.12 + send * 0.42, c.y + send * (0.06 + lift), c.z + pull * 0.08 + send * 0.1);
  // his eyes on the card: from where it comes in to where it goes out
  const on = span(g, 0, 0.12) * (1 - span(g, 1.0, 1.35));
  const across = -0.45 + 0.9 * span(g, 0.08, 0.9);
  return { R, L: Lh, on, look: { yaw: across, pitch: -0.3 + send * lift * 1.5 }, busy: g < 1.4 };
}

function target(now) {
  const t = introStart < 0 ? 0 : (now - introStart) / 1000;
  if (introStart >= 0 && t < INTRO) {
    // The intro: a blink, the work through his hands (workTarget), then a
    // glance at the headline, and back to you.
    const g = span(t, 3.3, 3.8) * (1 - span(t, 3.95, 4.45));
    if (t > 0.3 && introBlinks === 0) { introBlinks = 1; blinkStart = now; }
    if (t > 4.35 && introBlinks === 1) { introBlinks = 2; if (blinkStart < 0) blinkStart = now; }
    return { yaw: glance.yaw * g, pitch: glance.pitch * g, wave: 0, happy: 0, glow: 0, waveTime: 0 };
  }
  let look = { yaw: 0, pitch: 0 };
  const cta = hot && hero.querySelector('.hero-cta');
  if (cta) {
    const b = cta.getBoundingClientRect();
    look = lookAt(b.left + b.width / 2, b.top + b.height / 2);
  } else if (pointer && now - pointerAt < 6000) {
    look = lookAt(pointer.x, pointer.y);
  }
  look.pitch -= scrollDown * 0.3;
  return { yaw: look.yaw, pitch: look.pitch, wave: 0, happy: hot ? 1 : 0, glow: hot ? 1 : 0, waveTime: 0 };
}

function step(dt, now) {
  const g = target(now);
  const w = workTarget(now);
  g.yaw += (w.look.yaw - g.yaw) * w.on;
  g.pitch += (w.look.pitch - g.pitch) * w.on;
  const kh = 1 - Math.exp(-dt * 16);
  let handsAway = 0;
  for (const s of ['L', 'R']) {
    if (!hand[s] || dt === 0) hand[s] = w[s].clone();
    else hand[s].lerp(w[s], kh);
    handsAway = Math.max(handsAway, hand[s].distanceTo(w[s]));
  }
  const k1 = 1 - Math.exp(-dt * 7), k2 = 1 - Math.exp(-dt * 16), k3 = 1 - Math.exp(-dt * 5);
  cur.yaw += (g.yaw - cur.yaw) * k1;
  cur.pitch += (g.pitch - cur.pitch) * k1;
  cur.wave = g.wave;
  cur.happy += (g.happy - cur.happy) * k3;
  cur.glow += (g.glow - cur.glow) * k3;
  pulse *= Math.exp(-dt * 5);
  if (pulse < 0.01) pulse = 0;
  // The eyes lead the head: they get there first, then ease back as it turns.
  cur.eyeX += ((g.yaw - cur.yaw) * 0.6 + g.yaw * 0.25 - cur.eyeX) * k2;
  cur.eyeY += ((g.pitch - cur.pitch) * 0.6 + g.pitch * 0.25 - cur.eyeY) * k2;
  if (g.waveTime > 0) waveT = g.waveTime;

  buddy.pose({ t: 0, sit: 0, walk: 0, look: { yaw: cur.yaw, pitch: cur.pitch }, wave: cur.wave, waveT, work: 1, hands: hand });

  let blink = 0;
  if (blinkStart >= 0) {
    const b = (now - blinkStart) / 160;
    blink = b < 1 ? Math.sin(b * Math.PI) : 0;
    if (b >= 1) blinkStart = -1;
  }
  if (eyes) {
    eyes.position.set(eyeHome.x + clamp(cur.eyeX, -0.6, 0.6) * 0.03, eyeHome.y + clamp(cur.eyeY, -0.5, 0.5) * 0.025, eyeHome.z);
    eyes.scale.y = eyeScaleY * Math.max(0.08, 1 - blink * 0.92 - cur.happy * 0.45);
  }
  for (const [m, base] of glows) m.emissiveIntensity = base * (1 + cur.glow * 0.7 + pulse * 0.9);

  const t = introStart < 0 ? INTRO : (now - introStart) / 1000;
  const settled = t >= INTRO && blinkStart < 0 && pulse === 0 && !w.busy && handsAway < 1e-3 &&
    Math.abs(g.yaw - cur.yaw) < 2e-3 && Math.abs(g.pitch - cur.pitch) < 2e-3 &&
    Math.abs(g.happy - cur.happy) < 1e-2 && Math.abs(g.glow - cur.glow) < 1e-2 &&
    Math.abs(cur.eyeX - g.yaw * 0.25) < 2e-3 && Math.abs(cur.eyeY - g.pitch * 0.25) < 2e-3;
  return !settled;
}

function draw() {
  renderer.render(scene, camera);
  api.frames++;
}

// --- the loop: runs only while something is moving ------------------------------
let raf = 0, last = 0, visible = true, dead = false;
function kick() {
  if (raf || dead || !buddy || !visible || document.hidden || MODE) return;
  last = performance.now();
  raf = requestAnimationFrame(tick);
}
function tick(now) {
  raf = 0;
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  const moving = step(dt, now);
  draw();
  api.state = moving ? (introStart >= 0 && (now - introStart) / 1000 < INTRO ? 'intro' : 'moving') : 'settled';
  if (moving) raf = requestAnimationFrame(tick);
}

function fail(why) {
  dead = true;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  stage.classList.remove('is-live');
  canvas.remove();
  try { if (renderer) renderer.dispose(); } catch { /* already gone */ }
  api.state = 'failed:' + why;
  resolveReady(false);
}

// --- start ---------------------------------------------------------------------
async function start() {
  if (!renderer) return fail('webgl');
  const loader = new T.GLTFLoader();
  loader.setMeshoptDecoder(T.MeshoptDecoder);
  buddy = await loadBuddy(T, loader);
  scene.add(buddy.object);

  // His eyes are one mesh on the head; centre it so it can blink in place.
  buddy.joints.head.traverse((o) => {
    if (o.isMesh && o.material && o.material.name === 'eye_light') eyes = o;
  });
  if (eyes) {
    eyes.geometry = eyes.geometry.clone();
    eyes.geometry.computeBoundingBox();
    const c = eyes.geometry.boundingBox.getCenter(new T.Vector3());
    eyes.geometry.translate(-c.x, -c.y, -c.z);
    eyes.position.add(c.multiply(eyes.scale).applyQuaternion(eyes.quaternion));
    eyeHome = eyes.position.clone();
    eyeScaleY = eyes.scale.y;                        // the compressed model stores parts scaled, not at 1
  }
  buddy.object.traverse((o) => { if (o.isMesh) paint(o); });
  buddy.object.traverse((o) => {
    const m = o.isMesh && o.material;
    if (m && m.emissive && m.emissive.getHex() !== 0 && /core_light|signal_amber|glow_strip/.test(m.name) && !glows.some(([x]) => x === m)) {
      glows.push([m, m.emissiveIntensity]);
    }
  });

  if (MODE === 'poster') {
    posterLayout(Math.min(2000, Math.max(100, parseFloat(q.get('ppm')) || 700)));
    buddy.pose({ t: 0, sit: 0, walk: 0, work: 1 });
    draw();
    api.poster = canvas.toDataURL('image/webp', parseFloat(q.get('quality')) || 0.9);
    api.state = 'poster';
    resolveReady(true);
    return;
  }

  layout();
  step(0, performance.now());
  draw();
  stage.classList.add('is-live');
  api.state = 'still';
  resolveReady(true);
  if (MODE === 'still') return;

  // He comes alive once the canvas has faded in, if the hero is still in view.
  setTimeout(() => {
    if (dead) return;
    glance = headline();
    if (visible && scrollY < L.h * 0.5) introStart = performance.now();
    kick();
  }, 650);
}

// --- the visitor -------------------------------------------------------------------
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
// Six seconds after the pointer stops, he looks back at you (see target()).
let lookBack = 0;
const watchPointer = () => { clearTimeout(lookBack); lookBack = setTimeout(kick, 6050); };
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' && !finePointer) return;
  const idle = performance.now() - pointerAt > 2500;
  pointer = { x: e.clientX, y: e.clientY };
  pointerAt = performance.now();
  if (idle && blinkStart < 0 && introStart >= 0) blinkStart = pointerAt;
  watchPointer();
  kick();
}, { passive: true });
addEventListener('pointerdown', (e) => {
  pointer = { x: e.clientX, y: e.clientY };
  pointerAt = performance.now();
  watchPointer();
  kick();
}, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { pointer = null; kick(); });
addEventListener('scroll', () => {
  scrollDown = clamp(scrollY / Math.max(1, L.h), 0, 1);
  kick();
}, { passive: true });

addEventListener('nb:handled', (e) => {
  if (!buddy || dead) return;
  pulse = 1;
  moveAt = performance.now();
  moveKind = e.detail && Number.isFinite(e.detail.kind) ? e.detail.kind : 1;
  kick();
});

const cta = hero.querySelector('.hero-cta');
if (cta) {
  const on = () => { if (!hot) blinkStart = performance.now(); hot = true; kick(); };
  const off = () => { hot = false; kick(); };
  cta.addEventListener('pointerenter', on);
  cta.addEventListener('pointerleave', off);
  cta.addEventListener('focus', on);
  cta.addEventListener('blur', off);
}

new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); }).observe(hero);
document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
new ResizeObserver(() => {
  if (!buddy || dead || MODE === 'poster') return;
  try {
    layout();
    step(0, performance.now());
    draw();
  } catch (err) {
    console.warn('[hero] Buddy stays a picture:', err && err.message ? err.message : err);
    fail('resize');
  }
}).observe(stage);
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('context'); });

start().catch((err) => {
  console.warn('[hero] Buddy stays a picture:', err && err.message ? err.message : err);
  fail('load');
});
