/* js/desk-scene.js — Buddy at his desk, behind the words on desk.html.
 *
 * The room is brand/3d/desk.glb (built and lit in Blender by
 * brand-src/desk/build_room.py), he is the homepage's Buddy under the
 * homepage's lights, what he does is js/desk-moves.js and what is on his
 * monitor is js/desk-screen.js. The camera never moves.
 *
 * The page decides where the desk is: the scene lines its far edge up with the
 * top of .desk-picks, so the words always sit on the wood. Reduce Motion gets
 * a calm Buddy with his monitor still playing (?motion=full overrides it). Off
 * screen the loop stops. No WebGL or no model: a still picture, and the page
 * works the same.
 */
import * as T from '/js/vendor/three/three-home.min.js';
import { loadBuddy } from './home/buddy-model.js?v=desk1';
import { createDesk, TOP } from './desk-moves.js?v=desk1';
import { createScreen } from './desk-screen.js?v=desk2';

const room = document.querySelector('.desk');
const host = document.querySelector('.desk-scene');
const picksEl = document.querySelector('.desk-picks');
const title = document.querySelector('.desk-words');
const api = window.NB_DESK = { state: 'loading', frames: 0, painted: 0, shown: 0, move: null, play: () => {} };

const BPM = 104;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const params = new URLSearchParams(location.search);
const full = params.get('motion') === 'full' || params.get('dance') === 'full';
const calmQuery = full ? { matches: false, addEventListener() {} } : matchMedia('(prefers-reduced-motion: reduce)');

// --- the three things to pick ------------------------------------------------------
// In the page they are plain headings with a link each; here they become buttons.
const picks = [...document.querySelectorAll('.pick')];
let chosen = 0, onPick = () => {};
function choose(i) {
  chosen = i;
  picks.forEach((li, n) => {
    li.classList.toggle('is-on', n === i);
    li.querySelector('button').setAttribute('aria-pressed', String(n === i));
  });
}
for (const [i, li] of picks.entries()) {
  const name = li.querySelector('.pick-name'), b = document.createElement('button');
  b.type = 'button'; b.className = 'pick-btn'; b.textContent = name.textContent;
  name.replaceChildren(b);
  li.addEventListener('click', (e) => { if (!e.target.closest('a')) { choose(i); onPick(i); } });
}
choose(0);
room.classList.add('is-pickable');

function gone(why) {
  api.state = 'off:' + why;
  onPick = () => {};
  cancelAnimationFrame(raf); raf = 0; buddy = null;
  host.replaceChildren();
  const im = new Image(1500, 1250);
  im.src = '/brand/desk-still.webp'; im.alt = ''; im.className = 'desk-still';
  picksEl.prepend(im);
}

// --- renderer and light: the homepage's, exactly ---------------------------------------
const canvas = document.createElement('canvas');
let renderer = null;
try {
  const opts = { alpha: true, antialias: true, depth: true, stencil: false, premultipliedAlpha: true };
  const gl = canvas.getContext('webgl2', opts);
  if (!gl) throw new Error('no WebGL2');
  renderer = new T.WebGLRenderer({ canvas, context: gl, ...opts });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
} catch { renderer = null; }

const scene = new T.Scene();
scene.add(new T.HemisphereLight(0xeef0f6, 0x8a7a6a, 0.7));
for (const [color, power, at] of [[0xfffaf2, 2.9, [1.6, 3.4, 4.6]], [0xb7adff, 1.1, [-3.2, 2.6, -2.6]], [0xc4d4fa, 0.9, [3.4, 1.4, -2.8]], [0xfff4ea, 0.6, [-2.4, 0.4, 3]]]) {
  const l = new T.DirectionalLight(color, power); l.position.set(...at); scene.add(l);
}

// Painted armour, as in js/playbook-buddy.js: the same speckle and mottle.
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

// Where the wall is bare it is exactly the page's paper, so it has no edge.
function melt(m) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.paper = { value: new T.Color(0xf2ede6) };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 paper;')
      .replace('#include <map_fragment>', `#include <map_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, paper, smoothstep(0.94, 0.975, diffuseColor.g / paper.g));`);
  };
}

// --- the view: eye level across the desk, level, never moving --------------------------
// It is framed by sliding the picture, not by tilting, so his desk stays square to you.
const EYE = 1.5, DIST = 3.9, EDGE_Z = 0.17;
const LEFT = -0.84, RIGHT = 1.82, HANDS = 1.95;   // his elbow to the monitor's far side; arms up
const camera = new T.PerspectiveCamera(30, 1, 0.1, 40);
const headAt = { x: 0, y: 0 };

function resize() {
  const w = host.clientWidth, h = host.clientHeight;
  if (!w || !h) return;
  const phone = w <= 820 || w < h;
  const line = picksEl.offsetTop;                             // where the page wants the desk's far edge
  const words = title.getBoundingClientRect(), box = host.getBoundingClientRect();
  const roof = phone ? words.bottom - box.top : 84;           // under the words, or under the menu
  const side = phone ? 0 : parseFloat(getComputedStyle(picksEl).paddingRight) || 0;
  const scale = Math.min((line - roof) / (HANDS - TOP), (phone ? w : w * 0.66) / (RIGHT - LEFT));   // px per metre at his chair
  const right = phone ? w / 2 + (RIGHT - LEFT) / 2 * scale : w - side;
  const eyeX = phone ? 0.4 : 0.35, f = scale * DIST;

  renderer.setPixelRatio(Math.min(phone ? 1.75 : 2, devicePixelRatio || 1));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = 2 * Math.atan(h / 2 / f) * 180 / Math.PI;
  camera.position.set(eyeX, EYE, DIST);
  camera.rotation.set(0, 0, 0);
  const ox = w / 2 + (RIGHT - eyeX) * scale - right;
  const oy = h / 2 + (EYE - TOP) * f / (DIST - EDGE_Z) - line;
  camera.setViewOffset(w, h, ox, oy, w, h);
  headAt.x = w / 2 - eyeX * scale - ox;
  headAt.y = h / 2 + (EYE - 1.42) * scale - oy;
}

// --- every frame --------------------------------------------------------------------
const desk = createDesk({ entrance: !calmQuery.matches, onScreen: (i) => { screen.show(i); api.shown = i; } });
const screen = createScreen({ small: innerWidth <= 600, calm: calmQuery.matches });
desk.setCalm(calmQuery.matches);
calmQuery.addEventListener('change', (e) => { desk.setCalm(e.matches); screen.setCalm(e.matches); });

let buddy = null, monitor = null, mug = null, picture = null, eyes = null, eyeHome = null, eyeScaleY = 1;
let beat = 0, seen = 0, visible = true, raf = 0, last = 0, blinkAt = 0, blinkStart = -1;
const V3 = () => new T.Vector3();
const hand = () => ({ tip: V3(), fingers: V3(), palm: V3(), pole: V3() });
const grip = { L: hand(), R: hand() };
const dance = { g: 1, pelvis: null, waist: null, chest: null, head: null, feet: { L: new T.Vector3(0.22, 0.02, 0.4), R: new T.Vector3(-0.22, 0.02, 0.4) } };
const FORWARD = { yaw: 0, pitch: 0 };
const qa = new T.Quaternion(), qb = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), va = V3(), vb = V3(), vc = V3();

// Turn the mug the way its own axes say.
function setBasis(o, [x, y]) {
  vb.fromArray(y).normalize();
  qa.setFromUnitVectors(UP, vb);
  va.set(1, 0, 0).applyQuaternion(qa); vc.fromArray(x);
  const turn = Math.atan2(new T.Vector3().crossVectors(va, vc).dot(vb), va.dot(vc));
  o.quaternion.copy(qb.setFromAxisAngle(vb, turn).multiply(qa));
}

function frame(now) {
  raf = 0;
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
  last = now; seen += dt; beat += dt * BPM / 60;
  api.beat = beat;
  if (seen > 2.6) desk.greet();              // he lets you walk up first

  const f = desk.update(beat, dt);
  api.move = f.name;
  monitor.rotation.y = f.monitor;
  mug.position.fromArray(f.mug.pos); setBasis(mug, f.mug.basis);
  for (const s of ['L', 'R']) for (const k in grip[s]) grip[s][k].fromArray(f.hands[s][k]);
  dance.pelvis = f.pelvis; dance.waist = f.waist; dance.chest = f.chest; dance.head = f.head;
  buddy.pose({ t: now / 1000, sit: 1, look: FORWARD, grip, dance });

  if (now >= blinkAt) { blinkStart = now; blinkAt = now + 2500 + Math.random() * 3000; }
  if (eyes) {
    const b = blinkStart >= 0 ? (now - blinkStart) / 160 : 1, s = b < 1 ? Math.sin(b * Math.PI) : 0;
    eyes.scale.y = eyeScaleY * Math.max(0.08, 1 - s * 0.92);
    eyes.position.set(eyeHome.x + clamp(f.eyes.yaw, -0.6, 0.6) * 0.03, eyeHome.y + clamp(f.eyes.pitch, -0.5, 0.5) * 0.025, eyeHome.z);
  }
  if (screen.draw(beat)) { picture.needsUpdate = true; api.painted++; }

  renderer.render(scene, camera);
  api.frames++;
  kick();
}
function kick() {
  if (raf || !buddy) return;
  if (!visible || document.hidden) { api.state = 'resting'; last = 0; return; }
  api.state = 'live';
  raf = requestAnimationFrame(frame);
}

async function start() {
  if (!renderer) return gone('webgl');
  const loader = new T.GLTFLoader();
  loader.setMeshoptDecoder(T.MeshoptDecoder);
  const [set, b] = await Promise.all([loader.loadAsync('/brand/3d/desk.glb?v=desk1'), loadBuddy(T, loader),
    document.fonts.load('40px "Brick Sans"').catch(() => {}), document.fonts.load('600 40px Montserrat').catch(() => {})]);
  // The room's light is baked in and its wall is the page's own paper: show it as it is.
  set.scene.traverse((o) => { if (o.isMesh && o.material.isMeshBasicMaterial) o.material.toneMapped = false; });
  set.scene.getObjectByName('wall').traverse((o) => { if (o.isMesh) melt(o.material); });
  scene.add(set.scene, b.object);
  monitor = set.scene.getObjectByName('monitor_head'); mug = set.scene.getObjectByName('mug');
  const glass = set.scene.getObjectByName('screen');
  picture = new T.CanvasTexture(screen.canvas);
  picture.colorSpace = T.SRGBColorSpace; picture.flipY = false;
  picture.generateMipmaps = false; picture.minFilter = T.LinearFilter; picture.anisotropy = 4;
  glass.material = new T.MeshBasicMaterial({ map: picture, toneMapped: false });

  b.joints.head.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'eye_light') eyes = o; });
  if (eyes) {
    eyes.geometry = eyes.geometry.clone();
    eyes.geometry.computeBoundingBox();
    const c = eyes.geometry.boundingBox.getCenter(new T.Vector3());
    eyes.geometry.translate(-c.x, -c.y, -c.z);
    eyes.position.add(c.multiply(eyes.scale).applyQuaternion(eyes.quaternion));
    eyeHome = eyes.position.clone(); eyeScaleY = eyes.scale.y;
  }
  b.object.traverse((o) => { if (o.isMesh) paint(o); });
  buddy = b;

  host.replaceChildren(canvas);
  canvas.addEventListener('webglcontextlost', () => gone('lost'), { once: true });
  resize();
  new ResizeObserver(resize).observe(host);
  new ResizeObserver(resize).observe(title);
  onPick = (i) => desk.pick(i);
  if (chosen !== 0) desk.pick(chosen);       // picked before he was ready
  api.play = (n) => desk.play(n);
  kick();
  requestAnimationFrame(() => host.classList.add('is-live'));

  addEventListener('pointermove', (e) => {
    const r = host.getBoundingClientRect();
    desk.lookAt((e.clientX - r.left - headAt.x) / innerWidth * 1.3, -(e.clientY - r.top - headAt.y) / innerHeight * 0.8);
  }, { passive: true });
  // Poke him and he waves.
  room.addEventListener('click', (e) => {
    if (e.target.closest('a, button, .pick')) return;
    const r = host.getBoundingClientRect(), w = Math.min(170, r.width * 0.2);
    if (Math.abs(e.clientX - r.left - headAt.x) < w && e.clientY - r.top > headAt.y - 90 && e.clientY - r.top < picksEl.offsetTop) desk.hello();
  });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }).observe(room);
  document.addEventListener('visibilitychange', kick);
}

start().catch((e) => { console.warn('desk-scene:', e && e.message); gone('load'); });
