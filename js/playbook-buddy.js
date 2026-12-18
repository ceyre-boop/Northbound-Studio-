/* js/playbook-buddy.js — Buddy dancing in the background of the playbook hero.
 *
 * He has the right side of the hero to himself. He walks in from the right
 * edge, waves hello, catches the vibe, then dances a hip-hop set at 104 BPM and every
 * couple of phrases struts off to a new spot (the routine is
 * js/playbook-dance.js; the body is buddy.pose({ dance }) in
 * js/home/buddy-model.js). His head follows the pointer, and he jumps for joy
 * when the main button is hovered. Reduce Motion gets the set on the spot
 * (no strut or spin); ?dance=full overrides it.
 * Off screen he winds down and the loop stops. No WebGL or no model: the
 * element goes and the page is unchanged.
 */
import * as T from '/js/vendor/three/three-home.min.js';
import { loadBuddy } from './home/buddy-model.js?v=dance3';
import { createDancer } from './playbook-dance.js?v=g2g1';

const host = document.querySelector('.hero-buddy');
const hero = document.querySelector('.hero');
const api = window.NB_PB = { state: 'loading', frames: 0, phrase: null, play: () => {} };

const BPM = 104;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function gone(why) {
  api.state = 'off:' + why;
  if (host) host.remove();
}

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

// --- scene: the homepage's studio light, the ground tone warmed for paper ----------
const scene = new T.Scene();
scene.add(new T.HemisphereLight(0xeef0f6, 0x8a7a6a, 0.7));
const key = new T.DirectionalLight(0xfffaf2, 2.9); key.position.set(1.6, 3.4, 4.6); scene.add(key);
const rimV = new T.DirectionalLight(0xb7adff, 1.1); rimV.position.set(-3.2, 2.6, -2.6); scene.add(rimV);
const rimB = new T.DirectionalLight(0xc4d4fa, 0.9); rimB.position.set(3.4, 1.4, -2.8); scene.add(rimB);
const fill = new T.DirectionalLight(0xfff4ea, 0.6); fill.position.set(-2.4, 0.4, 3); scene.add(fill);

const DIST = 7, VIEW_H = 3.45, MID_Y = 1.66;  // feet to hands up mid-jump
const camera = new T.PerspectiveCamera(2 * Math.atan(VIEW_H / 2 / DIST) * 180 / Math.PI, 1, 0.1, 40);
camera.position.set(0, MID_Y, DIST);
camera.lookAt(0, MID_Y, 0);

// The artist's armour is painted: the same speckle and mottle as the homepage.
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

// --- state ----------------------------------------------------------------------
// Reduce Motion dances on the spot; ?dance=full shows the whole thing anyway.
const fullDance = new URLSearchParams(location.search).get('dance') === 'full';
const calmQuery = fullDance ? { matches: false, addEventListener() {} } : matchMedia('(prefers-reduced-motion: reduce)');
const dancer = createDancer({ entrance: true });
dancer.setCalm(calmQuery.matches);
calmQuery.addEventListener('change', (e) => dancer.setCalm(e.matches));

let buddy = null, eyes = null, eyeHome = null, eyeScaleY = 1;
let beat = 0, amp = 0, visible = true, raf = 0, last = 0, blinkAt = 0, blinkStart = -1;
const look = { yaw: 0, pitch: 0 }, lookGoal = { yaw: 0, pitch: 0 };
api.play = (name) => dancer.play(name);

// What buddy.pose({ dance }) reads, filled in from the dancer each frame.
const V3 = () => new T.Vector3();
const dance = {
  g: 0, pelvis: null, waist: null, chest: null, head: null,
  feet: { L: V3(), R: V3() },
  arms: { L: { off: V3(), pole: V3() }, R: { off: V3(), pole: V3() } },
};

function resize() {
  const w = host.clientWidth, h = host.clientHeight;
  if (!w || !h) return;
  // A phone draws him at 1.5x: sharp enough at 200px tall, and it keeps the GPU free for scrolling.
  renderer.setPixelRatio(Math.min(innerWidth <= 600 ? 1.5 : 2, devicePixelRatio || 1));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // How far he may walk either side: the stage's half-width a step nearer
  // than centre, less his own reach.
  dancer.setRoam(VIEW_H / 2 * camera.aspect * (DIST - 0.3) / DIST - 0.95);
}

function frame(now) {
  raf = 0;
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
  last = now;

  // Wind up when the hero is in view, wind down (then stop) when it isn't.
  const calm = calmQuery.matches;
  const goal = visible && !document.hidden ? (calm ? 0.8 : 1) : 0;
  amp += (goal - amp) * Math.min(1, dt * 4);
  beat += dt * BPM / 60;
  api.beat = beat; // the page grooves on this beat too (js/playbook.js)

  const f = dancer.update(beat, dt);
  api.phrase = f.name;
  buddy.object.position.set(f.pos[0], 0, f.pos[1]);
  buddy.object.rotation.y = f.yaw;
  dance.g = amp;
  dance.pelvis = f.pelvis; dance.waist = f.waist; dance.chest = f.chest; dance.head = f.head;
  for (const s of ['L', 'R']) {
    dance.feet[s].fromArray(f.feet[s]);
    dance.arms[s].off.fromArray(f.arms[s].off);
    dance.arms[s].pole.fromArray(f.arms[s].pole);
  }
  look.yaw += (lookGoal.yaw - look.yaw) * Math.min(1, dt * 5);
  look.pitch += (lookGoal.pitch - look.pitch) * Math.min(1, dt * 5);
  buddy.pose({ t: now / 1000, look: { yaw: look.yaw * 0.6, pitch: look.pitch * 0.6 }, dance });

  // Blink now and then.
  if (now >= blinkAt) { blinkStart = now; blinkAt = now + 2500 + Math.random() * 3000; }
  if (eyes) {
    const b = blinkStart >= 0 ? (now - blinkStart) / 160 : 1;
    const s = b < 1 ? Math.sin(b * Math.PI) : 0;
    eyes.scale.y = eyeScaleY * Math.max(0.08, 1 - s * 0.92);
    eyes.position.set(eyeHome.x + clamp(look.yaw, -0.6, 0.6) * 0.03, eyeHome.y + clamp(look.pitch, -0.5, 0.5) * 0.025, eyeHome.z);
  }

  renderer.render(scene, camera);
  api.frames++;
  if (goal > 0 || amp > 0.01) kick();
  else { api.state = 'resting'; last = 0; }
}
function kick() {
  if (raf || !buddy) return;
  api.state = 'live';
  raf = requestAnimationFrame(frame);
}

async function start() {
  if (!host || !hero) return;
  if (!renderer) return gone('webgl');
  host.appendChild(canvas);
  const loader = new T.GLTFLoader();
  loader.setMeshoptDecoder(T.MeshoptDecoder);
  buddy = await loadBuddy(T, loader);
  scene.add(buddy.object);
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
    eyeScaleY = eyes.scale.y;
  }
  buddy.object.traverse((o) => { if (o.isMesh) paint(o); });

  resize();
  new ResizeObserver(resize).observe(host);
  kick();
  requestAnimationFrame(() => host.classList.add('is-live'));

  // His head follows the pointer, gently.
  addEventListener('pointermove', (e) => {
    const r = host.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height * 0.2;
    lookGoal.yaw = clamp((e.clientX - cx) / innerWidth * 1.3, -0.6, 0.6);
    lookGoal.pitch = clamp(-(e.clientY - cy) / innerHeight * 0.8, -0.3, 0.3);
  }, { passive: true });
  // He celebrates when someone goes for the button.
  for (const b of hero.querySelectorAll('.btn')) {
    const cheer = () => dancer.cheer();
    b.addEventListener('pointerenter', cheer);
    b.addEventListener('focus', cheer);
  }
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }).observe(hero);
  document.addEventListener('visibilitychange', kick);
}

start().catch((e) => { console.warn('playbook-buddy:', e && e.message); gone('load'); });
