/* js/ai.js — /ai: scrolling sends the next text, and Buddy acts it out.
 *
 * The thread is real text in ai.html. Each text has a beat in the scene, and
 * beat i plays P from i-1 to i, then holds still, so wherever the scroll stops
 * he stands in a finished pose. Everything is a function of P, so scrolling
 * back plays it backwards.
 *
 *   0-1   he shows the website he's been handed
 *   2-4   it turns into a file, drops into a pile of files, nobody can find it
 *   5-7   three locked doors light up: hosting, domain, DNS
 *   8-9   he walks past and opens all three; the website is behind them
 *   10    the website comes out, live
 *   11-13 he goes to the desk and sorts the mail
 *   14-16 he holds one reply up, gets the yes, sends it
 *   17-19 he waves, then dances
 *
 * Reduce Motion: the pose changes with each text and nothing travels.
 * ?motion=full plays it all anyway. No WebGL: a picture of him, same thread.
 * window.NB_AI = { state, beat, P } for checking. */
import * as T from '/js/vendor/three/three-home.min.js';
import { loadBuddy } from '/js/home/buddy-model.js?v=dance3';
import { createDancer } from '/js/playbook-dance.js?v=g2g1';

const full = new URLSearchParams(location.search).get('motion') === 'full';
if (full) document.documentElement.classList.add('full');
const calmQuery = matchMedia('(prefers-reduced-motion: reduce)');
const calm = () => !full && calmQuery.matches;

const track = document.querySelector('.track');
const stage = document.querySelector('.stage');
const hint = document.querySelector('.hint');
const texts = [...document.querySelectorAll('.m')];
const LAST = texts.length - 1;
const api = window.NB_AI = { state: 'loading', beat: 0, P: 0 };

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (u) => { u = clamp(u); return u * u * (3 - 2 * u); };
const span = (v, a, b) => smooth((v - a) / (b - a));
const lerp = (a, b, u) => a + (b - a) * u;

// --- the thread ------------------------------------------------------------------
let beat = 0, kick = () => {};
function read() {
  const step = (track.offsetHeight - innerHeight) / (LAST - 0.5);
  const n = clamp(1 + Math.floor(scrollY / step), 1, LAST);
  texts.forEach((m, i) => m.classList.toggle('in', i <= n));
  hint.classList.toggle('off', scrollY > step * 0.5);
  if (n !== beat) { beat = api.beat = n; kick(); }
}
texts[0].classList.add('in');
setTimeout(() => {
  read();
  addEventListener('scroll', read, { passive: true });
  addEventListener('resize', read);
}, scrollY > 10 || calm() ? 0 : 900);
// Tabbing to the button at the end of the thread brings the thread with it.
document.getElementById('start').addEventListener('focus', () => { if (beat < LAST) scrollTo(0, track.offsetHeight - innerHeight); });

// --- drawing on cards: the website, the file, the envelope, the reply ---------------
function card(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return new T.MeshBasicMaterial({ map: t, transparent: true, side: T.DoubleSide, toneMapped: false });
}
const box = (g, x, y, w, h, fill, r = 0) => { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
const word = (g, s, x, y, font, fill, align = 'left') => { g.font = font; g.fillStyle = fill; g.textAlign = align; g.fillText(s, x, y); };
const SANS = 'Montserrat, sans-serif';

const drawSite = (g, w, h) => {
  box(g, 0, 0, w, h, '#F7F8FF', 26);
  box(g, 0, 0, w, 70, '#DDE2FA', [26, 26, 0, 0]);
  for (let i = 0; i < 3; i++) { g.fillStyle = '#A3ADDD'; g.beginPath(); g.arc(42 + i * 34, 35, 10, 0, 7); g.fill(); }
  box(g, 160, 18, w - 200, 34, '#F7F8FF', 17);
  word(g, 'Your Business', 60, 150, `800 34px ${SANS}`, '#141A4A');
  box(g, w - 220, 118, 160, 46, '#3B5BFF', 8);
  word(g, 'Call us', w - 140, 149, `700 24px ${SANS}`, '#fff', 'center');
  word(g, 'Work you can', 60, 290, `800 76px ${SANS}`, '#141A4A');
  word(g, 'count on.', 60, 372, `800 76px ${SANS}`, '#141A4A');
  box(g, 60, 416, 400, 16, '#C3CAF0', 8); box(g, 60, 446, 320, 16, '#C3CAF0', 8);
  box(g, w - 360, 214, 300, 250, '#8FA3FF', 14);
  g.fillStyle = '#3B5BFF'; g.beginPath(); g.moveTo(w - 360, 440); g.lineTo(w - 250, 320); g.lineTo(w - 170, 400); g.lineTo(w - 120, 350); g.lineTo(w - 60, 410); g.lineTo(w - 60, 464); g.lineTo(w - 360, 464); g.fill();
  for (let i = 0; i < 3; i++) box(g, 60 + i * ((w - 80) / 3), 520, (w - 160) / 3, 120, '#E3E7FB', 14);
};
const drawFile = (lit) => (g, w, h) => {
  g.fillStyle = lit ? '#F7F8FF' : '#8C95CC';
  g.beginPath(); g.moveTo(14, 0); g.lineTo(w - 74, 0); g.lineTo(w, 74); g.lineTo(w, h - 14); g.lineTo(0, h - 14); g.lineTo(0, 0); g.fill();
  g.fillStyle = lit ? '#A3ADDD' : '#5D67A6'; g.beginPath(); g.moveTo(w - 74, 0); g.lineTo(w, 74); g.lineTo(w - 74, 74); g.fill();
  const ink = lit ? '#141A4A' : '#20285F';
  word(g, '</>', w / 2, h * 0.56, `800 92px ${SANS}`, ink, 'center');
  word(g, 'website.html', w / 2, h * 0.8, `700 32px ${SANS}`, ink, 'center');
};
const drawMail = (g, w, h) => {
  box(g, 0, 0, w, h, '#E9ECFF', 12);
  g.strokeStyle = '#7C88D6'; g.lineWidth = 9; g.beginPath(); g.moveTo(8, 12); g.lineTo(w / 2, h * 0.58); g.lineTo(w - 8, 12); g.stroke();
};
const drawReply = (ok) => (g, w, h) => {
  box(g, 0, 0, w, h, '#F7F8FF', 26);
  word(g, 'To: Dana', 50, 80, `700 38px ${SANS}`, '#5D67A6');
  box(g, 50, 108, w - 100, 4, '#DDE2FA');
  word(g, 'Yes, we can come look', 50, 182, `700 44px ${SANS}`, '#141A4A');
  word(g, 'at the roof Thursday.', 50, 240, `700 44px ${SANS}`, '#141A4A');
  word(g, 'Does 9 work?', 50, 298, `700 44px ${SANS}`, '#141A4A');
  box(g, 50, h - 128, ok ? 190 : 340, 82, ok ? '#3B5BFF' : '#DDE2FA', 41);
  word(g, ok ? 'Yes' : 'Waiting on you', ok ? 145 : 220, h - 73, `700 36px ${SANS}`, ok ? '#fff' : '#3A4488', 'center');
};
const drawGlow = (rgb) => (g, w) => {
  const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  for (let i = 0; i <= 8; i++) r.addColorStop(i / 8, `rgba(${rgb},${((1 - i / 8) ** 2).toFixed(3)})`);
  g.fillStyle = r; g.fillRect(0, 0, w, w);
};
const drawLabel = (s, font) => (g, w, h) => word(g, s, w / 2, h * 0.72, font, '#fff', 'center');

// --- the scene --------------------------------------------------------------------
const BG = 0x080B1E;
const scene = new T.Scene();
scene.background = new T.Color(BG);
scene.add(new T.HemisphereLight(0xdfe4ff, 0x20264e, 0.85));
const sun = (c, i, x, y, z) => { const l = new T.DirectionalLight(c, i); l.position.set(x, y, z); scene.add(l); return l; };
sun(0xfffaf2, 2.5, 1.6, 3.4, 4.6);
sun(0x8fa4ff, 2.6, -3.2, 2.6, -2.6);
sun(0x9db8ff, 2.2, 3.4, 1.4, -2.8);
sun(0xdfe6ff, 0.6, -2.4, 0.4, 3);
const camera = new T.PerspectiveCamera(26, 1, 0.1, 80);

const plane = (w, h, mat, parent = scene) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), mat); parent.add(m); return m; };
const solid = (color) => new T.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.25 });
const flat = (color) => new T.MeshBasicMaterial({ color, toneMapped: false });
// Show something at a size, or not at all.
const show = (o, s) => { o.visible = s > 0.002; if (o.visible) o.scale.setScalar(s); };

const LIT = new T.Color(0x9db0ff), DARK = new T.Color(0x232a5c);
const DOORS = [['HOSTING', -1.3], ['DOMAIN', 0], ['DNS', 1.3]], DW = 1.0, DH = 2.35, DZ = -1.35;
const SORT = [['NEEDS YOU', 0.62], ['REPLIES', 1.0], ['JUNK', 1.38]];
const set = {};

function build() {
  const pool = card(256, 256, drawGlow('66,88,220')); pool.opacity = 0.5; pool.depthWrite = false;
  set.pool = plane(7, 7, pool); set.pool.rotation.x = -Math.PI / 2; set.pool.position.y = 0.004;

  // The website, with the file on its back: turning it over is the trick.
  set.page = new T.Group(); scene.add(set.page);
  const halo = card(256, 256, drawGlow('120,146,255')); halo.opacity = 0.55; halo.depthWrite = false;
  set.pageHalo = plane(2.6, 2.1, halo, set.page); set.pageHalo.position.z = -0.03;
  set.site = plane(1.2, 0.8, card(1020, 680, drawSite), set.page);
  set.file = plane(0.62, 0.8, card(310, 400, drawFile(true)), set.page); set.file.position.z = 0.001;

  // The pile: a mound of the same file, over and over, round his feet.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dull = card(310, 400, drawFile(false)), geo = new T.PlaneGeometry(0.34, 0.44);
  set.pile = [];
  for (let i = 0; i < 130; i++) {
    const m = new T.Mesh(geo, dull), a = rnd() * Math.PI * 2, r = Math.sqrt(rnd());
    const x = Math.cos(a) * r * 1.3, z = 0.75 + Math.sin(a) * r * 0.75;
    m.userData = { x, z, y: 0.05 + (1 - r) * 0.78 * Math.sqrt(rnd()), at: rnd() * 0.5, drop: 2.6 + rnd() * 1.4 };
    m.rotation.set(-0.25 - rnd() * 1.0, (rnd() - 0.5) * 1.3, (rnd() - 0.5) * 2.4);
    scene.add(m); set.pile.push(m);
  }

  // Three doors.
  set.doors = DOORS.map(([name, x]) => {
    const g = new T.Group(); g.position.set(x, 0, DZ); scene.add(g);
    const frame = flat(DARK.getHex()), bar = (w, h, px, py) => { const b = new T.Mesh(new T.BoxGeometry(w, h, 0.1), frame); b.position.set(px, py, 0); g.add(b); };
    bar(0.05, DH, -DW / 2, DH / 2); bar(0.05, DH, DW / 2, DH / 2); bar(DW + 0.05, 0.05, 0, DH);
    const hinge = new T.Group(); hinge.position.set(-DW / 2 + 0.03, 0, 0); g.add(hinge);
    const leaf = new T.Mesh(new T.BoxGeometry(DW - 0.06, DH - 0.05, 0.05), solid(0x2a3270)); leaf.position.set(DW / 2 - 0.03, DH / 2 - 0.02, 0); hinge.add(leaf);
    const lock = flat(DARK.getHex());
    const knob = new T.Mesh(new T.BoxGeometry(0.1, 0.16, 0.05), lock); knob.position.set(DW - 0.2, DH * 0.46, 0.04); hinge.add(knob);
    const label = plane(1.24, 0.31, card(512, 128, drawLabel(name, "900 92px 'Brick Sans', Montserrat, sans-serif")), g); label.position.set(0, DH + 0.24, 0.02);
    const glow = card(256, 256, drawGlow('120,146,255')); glow.depthWrite = false;
    const spill = plane(1.9, 2.6, glow, g); spill.rotation.x = -Math.PI / 2; spill.position.set(0, 0.012, 0.75);
    return { g, frame, lock, hinge, label: label.material, glow };
  });

  // The desk and the mail.
  set.desk = new T.Group(); scene.add(set.desk);
  const top = new T.Mesh(new T.BoxGeometry(2.7, 0.06, 0.62), solid(0x2a3270)); top.position.set(0.28, -0.03, 0); set.desk.add(top);
  const edge = new T.Mesh(new T.BoxGeometry(2.7, 0.02, 0.01), flat(0x5d74ff)); edge.position.set(0.28, -0.03, 0.316); set.desk.add(edge);
  for (const [name, x] of SORT) { const l = plane(0.4, 0.075, card(512, 96, drawLabel(name, `800 66px ${SANS}`)), set.desk); l.position.set(x, -0.13, 0.32); }
  const mailMat = card(300, 200, drawMail), mailGeo = new T.PlaneGeometry(0.3, 0.2);
  set.mail = Array.from({ length: 9 }, (_, i) => { const m = new T.Mesh(mailGeo, mailMat); m.userData.pile = [1, 2, 1, 0, 2, 1, 1, 2, 0][i]; scene.add(m); return m; });
  set.reply = new T.Group(); scene.add(set.reply);
  const rh = card(256, 256, drawGlow('120,146,255')); rh.opacity = 0.5; rh.depthWrite = false;
  plane(2.5, 2, rh, set.reply).position.z = -0.03;
  set.wait = plane(1.15, 0.82, card(700, 500, drawReply(false)), set.reply);
  set.yes = plane(1.15, 0.82, card(700, 500, drawReply(true)), set.reply); set.yes.position.z = 0.004;
}

// --- where things are at P ----------------------------------------------------------
// He walks three times: [from P, x0, x1]. Yaw turns him into the walk and back.
const WALKS = [[5, 0, -2.15], [7, -2.15, 2.1], [10, 2.1, 0]];
function stand(P) {
  let x = 0, yaw = 0, walk = 0, phase = 0;
  for (const [p0, a, b] of WALKS) {
    if (P <= p0) break;
    const u = clamp(P - p0), dir = Math.sign(b - a);
    x = lerp(a, b, lerp(u, smooth(u), 0.6));
    walk = span(u, 0.02, 0.14) * (1 - span(u, 0.88, 0.99));
    yaw = dir * Math.PI / 2 * span(u, 0, 0.12) * (1 - span(u, 0.88, 1));
    phase = Math.abs(x - a) / buddy.STRIDE * Math.PI * 2;
  }
  return { x, yaw, walk, phase };
}

// The camera: what to frame, as [beat, centre x, centre y, width, height] in metres.
const SHOTS = [
  [0, 0, 1.3, 2.5, 2.75], [2, 0, 1.3, 2.7, 2.8], [3, 0, 1.2, 3.5, 3.0], [4, 0, 1.2, 3.5, 3.0],
  [5, -0.35, 1.4, 5.1, 3.2], [7, -0.35, 1.4, 5.1, 3.2], [8, 0.5, 1.4, 5.3, 3.2], [9, 0.5, 1.4, 5.3, 3.2],
  [10, 0.75, 1.4, 4.7, 3.1], [11, 0.3, 1.3, 3.4, 2.9], [13, 0.3, 1.3, 3.4, 2.9], [14, 0.3, 1.4, 3.4, 2.9],
  [16, 0.3, 1.4, 3.4, 2.9], [18, 0, 1.35, 3.0, 2.95], [19, 0, 1.45, 3.4, 3.3],
];
function shot(P) {
  let i = 0;
  while (i < SHOTS.length - 2 && P > SHOTS[i + 1][0]) i++;
  const a = SHOTS[i], b = SHOTS[i + 1], u = span(P, a[0], b[0]);
  return a.map((v, k) => lerp(v, b[k], u));
}
const V = (x, y, z) => new T.Vector3(x, y, z);
const mix3 = (a, b, u) => a.clone().lerp(b, u);

let buddy = null, eyes = null, eyeHome = null, eyeY = 1;
let W = 1, H = 1;
const dancer = createDancer();
const dance = { g: 0, feet: { L: V(), R: V() }, arms: { L: { off: V(), pole: V() }, R: { off: V(), pole: V() } } };
const gaze = { yaw: 0, pitch: 0 }, pointer = { yaw: 0, pitch: 0 };
let time = 0, danceBeat = 0;

function place(P, dt) {
  const c = buddy.CONSOLE, me = stand(P);

  // 0-4: the page in his hands, then a file, then lost in the pile.
  const turn = span(P, 1.05, 1.95), fall = clamp((P - 2.05) / 0.3), gone = span(P, 2.4, 2.75);
  const held = V(0, 1.22, 0.62);
  const out = span(P, 9.05, 9.95), back = span(P, 10.05, 10.5);          // 10: it comes out of the doors, live
  const behind = span(P, 7.1, 7.5);
  if (P < 5) {
    set.page.position.copy(held).y -= fall * fall * 0.75;
    set.page.rotation.set(0, turn * Math.PI, fall * 0.5);
    show(set.page, lerp(1, 0.95, turn) * (1 - gone));
    set.site.visible = turn < 0.5; set.file.visible = !set.site.visible;
    set.file.rotation.y = Math.PI;
    set.pageHalo.visible = turn < 0.5;
  } else {
    set.page.position.copy(mix3(V(0, 1.2, DZ - 0.5), V(-0.1, 1.45, -0.2), out));
    set.page.rotation.set(0, 0, 0);
    show(set.page, behind * lerp(3.1, 2.15, out) * (1 - back));
    set.site.visible = set.pageHalo.visible = true; set.file.visible = false;
  }
  const clear = span(P, 4.05, 4.5);
  for (const m of set.pile) {
    const d = m.userData, u = clamp((P - 2.12 - d.at) / 0.34);
    show(m, u > 0 ? 1 - clear : 0);
    m.position.set(d.x, d.y + d.drop * (1 - u * u), d.z);
  }

  // 5-10: the doors come up, light one at a time, open as he passes.
  const leave = span(P, 9.0, 9.5);
  set.doors.forEach((d, i) => {
    const up = span(P, 4.35 + i * 0.1, 4.8 + i * 0.1);
    d.g.visible = up > 0 && leave < 1;
    d.g.position.y = -3.4 * (1 - up) - 3.4 * leave;
    const lit = span(P, 5.1 + i * 0.28, 5.3 + i * 0.28);
    const pass = (DOORS[i][1] + 2.15) / 4.25;
    const open = span(P, 7.0 + pass * 0.8, 7.22 + pass * 0.8);
    d.frame.color.lerpColors(DARK, LIT, lit);
    d.lock.color.lerpColors(DARK, LIT, lit);
    d.label.opacity = lit;
    d.hinge.rotation.y = -open * 1.75;
    d.glow.opacity = open * 0.9 * (1 - leave);
  });

  // 12-16: the desk, the mail, and the one reply that waits for a yes.
  const desk = span(P, 11.0, 11.14) * (1 - span(P, 16.1, 16.6));
  const deskY = c.y - 0.07;
  set.desk.visible = desk > 0;
  set.desk.position.set(0, lerp(-0.6, deskY, desk), 0.5);
  let busy = 0, across = 0;
  const count = [0, 0, 0];
  set.mail.forEach((m, i) => {
    const t0 = 11.12 + i * 0.075, u = clamp((P - t0) / 0.2), k = m.userData.pile, n = count[k]++;
    const from = V(-0.9 + (i % 3) * 0.2, 3.3, 0.5), hand = V(-0.1, deskY + 0.28, 0.55), rest = V(SORT[k][1], deskY + 0.015 + n * 0.02, 0.5);
    m.position.copy(u < 0.55 ? mix3(from, hand, smooth(u / 0.55)) : mix3(hand, rest, smooth((u - 0.55) / 0.45)));
    if (u >= 0.55) m.position.y += Math.sin((u - 0.55) / 0.45 * Math.PI) * 0.16;
    m.rotation.set(lerp(-0.1, -1.35, span(u, 0.6, 1)), 0, lerp(0.35, (i % 3 - 1) * 0.1, u));
    show(m, u > 0 ? desk : 0);
    if (u > 0 && u < 1) { busy = 1; across = lerp(-0.5, 0.55, u); }
  });
  const lift = span(P, 13.1, 13.8), ok = span(P, 14.2, 14.6), send = clamp((P - 15.1) / 0.8);
  set.reply.position.copy(mix3(V(SORT[0][1], deskY + 0.1, 0.5), V(0, 1.5, 0.9), lift)).add(V(send * send * 3.4, send * send * 2.2, send * 0.6));
  set.reply.rotation.set(lerp(-1.2, 0, lift), 0, -send * 0.35);
  show(set.reply, lift * (1 + 0.07 * Math.sin(ok * Math.PI)));
  set.wait.visible = ok < 0.5; set.yes.visible = !set.wait.visible;
  set.reply.visible = set.reply.visible && send < 1;

  // Buddy.
  const holding = (1 - span(P, 2.0, 2.2)) || lift * (1 - span(P, 15.05, 15.3));
  const work = Math.max(1 - span(P, 2.0, 2.4), span(P, 11.0, 11.14) * (1 - span(P, 16.05, 16.5)));
  const present = span(P, 9.2, 9.9) * (1 - span(P, 10.0, 10.15));
  const tap = busy ? Math.sin(P * 42) : 0, hands = {};
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    const keys = V(side * c.x * 0.8 + across * 0.25 * busy, c.y + 0.06 + side * tap * 0.06, 0.42);
    const grip = P < 5 ? V(side * lerp(0.6, 0.27, turn), held.y - 0.06, held.z - 0.04) : V(side * 0.58, 1.44, 0.82);
    hands[s] = mix3(keys, grip, holding);
  }
  // Beside the live page, he shows it off with the near hand.
  if (present > 0) hands.R = V(-0.72, 1.5, 0.22);
  hands.L = present > 0 ? V(0.44, 0.93, 0.07) : hands.L;

  const no = Math.sin(clamp(P - 3.3, 0, 0.6) / 0.6 * Math.PI * 4) * 0.32;            // 4: he shakes his head
  const doorsLook = span(P, 5.0, 5.2) * (1 - span(P, 6.1, 6.6));
  let yaw = no + doorsLook * 0.55 - present * 0.45, pitch = 0;
  pitch -= 0.42 * span(P, 2.1, 2.5) * (1 - span(P, 3.0, 3.25));                      // down at the pile
  pitch -= 0.3 * span(P, 0.05, 0.25) * (1 - span(P, 0.6, 0.85));                     // 1: a look at the page
  yaw += across * busy; pitch -= 0.3 * busy;
  pitch -= 0.25 * span(P, 14.1, 14.3) * (1 - span(P, 14.6, 14.9));
  yaw += 0.5 * send * (1 - span(P, 15.9, 16.2));
  const free = 1 - Math.max(busy, me.walk);
  gaze.yaw += (yaw + pointer.yaw * free - gaze.yaw) * (dt ? 1 - Math.exp(-dt * 12) : 1);
  gaze.pitch += (pitch + pointer.pitch * free - gaze.pitch) * (dt ? 1 - Math.exp(-dt * 12) : 1);
  const wave = span(P, 17.1, 17.5) * (1 - span(P, 18.0, 18.3));

  dance.g = span(P, 18.1, 18.6);
  if (dance.g > 0) {
    danceBeat += dt * 104 / 60;
    const f = dancer.update(danceBeat, dt);
    dance.pelvis = f.pelvis; dance.waist = f.waist; dance.chest = f.chest; dance.head = f.head;
    for (const s of ['L', 'R']) { dance.feet[s].fromArray(f.feet[s]); dance.arms[s].off.fromArray(f.arms[s].off); dance.arms[s].pole.fromArray(f.arms[s].pole); }
    me.x += f.pos[0] * dance.g; me.yaw += f.yaw * dance.g;
    buddy.object.position.set(me.x, 0, f.pos[1] * dance.g);
  } else buddy.object.position.set(me.x, 0, 0);
  buddy.object.rotation.y = me.yaw;
  buddy.pose({ t: time, walk: me.walk, phase: me.phase, look: gaze, wave, waveT: calm() ? 0.18 : time, work: Math.max(work, present), hands, dance: dance.g > 0 ? dance : null });
  set.pool.position.x = me.x;

  const blink = time % 4.3 < 0.16 && !calm() ? Math.sin((time % 4.3) / 0.16 * Math.PI) : 0;
  eyes.scale.y = eyeY * (1 - blink * 0.9);
  eyes.position.set(eyeHome.x + clamp(gaze.yaw, -0.6, 0.6) * 0.03, eyeHome.y + clamp(gaze.pitch, -0.5, 0.5) * 0.025, eyeHome.z);
}

// Frame the shot in the part of the stage the thread leaves free: the right of
// a wide screen, everything under the header on a phone.
function frame(P) {
  const [, x, y, w, h] = shot(P), wide = innerWidth > 820;
  const left = wide ? document.querySelector('.chat').getBoundingClientRect().right + 24 : 0, topEdge = wide ? 76 : 62;
  const rw = W - left, rh = H - topEdge - (wide ? 24 : 6);
  const perMetre = Math.min(rw / w, rh / h), dist = H / perMetre / 2 / Math.tan(camera.fov * Math.PI / 360);
  camera.aspect = W / H;
  camera.position.set(x, y + 0.1, dist);
  camera.lookAt(x, y, 0);
  camera.setViewOffset(W, H, W / 2 - (left + rw / 2), H / 2 - (topEdge + rh / 2), W, H);
}

async function start() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) throw new Error('no WebGL2');
  const renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true });
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const loader = new T.GLTFLoader();
  loader.setMeshoptDecoder(T.MeshoptDecoder);
  // The cards are drawn once, so the faces they use have to be here first.
  const fonts = Promise.all(["900 40px 'Brick Sans'", `800 40px ${SANS}`, `700 40px ${SANS}`].map((f) => document.fonts.load(f).catch(() => {})));
  [buddy] = await Promise.all([loadBuddy(T, loader), fonts]);
  scene.add(buddy.object);
  buddy.joints.head.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'eye_light') eyes = o; });
  eyes.geometry = eyes.geometry.clone();
  eyes.geometry.computeBoundingBox();
  const mid = eyes.geometry.boundingBox.getCenter(V());
  eyes.geometry.translate(-mid.x, -mid.y, -mid.z);
  eyes.position.add(mid.multiply(eyes.scale).applyQuaternion(eyes.quaternion));
  eyeHome = eyes.position.clone(); eyeY = eyes.scale.y;
  build();
  dancer.setRoam(0.35);

  let P = 0, raf = 0, last = 0, visible = true;
  // How long each beat takes to play, in seconds; the rest take one.
  const SECS = { 2: 1.1, 3: 1.6, 4: 1.3, 5: 2.3, 6: 2.6, 8: 4.2, 10: 1.5, 11: 2.4, 12: 5.5, 14: 1.3, 16: 1.1 };
  const draw = (dt) => { api.P = P; place(P, dt); frame(P); camera.updateProjectionMatrix(); renderer.render(scene, camera); };
  const resize = () => {
    W = stage.clientWidth || 1; H = stage.clientHeight || 1;
    renderer.setPixelRatio(Math.min(innerWidth <= 820 ? 2 : 1.75, devicePixelRatio || 1));
    renderer.setSize(W, H, false);
    draw(0);
  };
  const tick = (now) => {
    raf = 0;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
    last = now; time += dt;
    const gap = beat - P;
    // One text behind plays at its own pace; further behind, he catches up.
    const pace = Math.max(1, Math.abs(gap) ** 1.6) / (SECS[gap > 0 ? Math.floor(P + 1e-6) + 1 : Math.ceil(P - 1e-6)] || 1);
    P = Math.abs(gap) <= pace * dt ? beat : P + Math.sign(gap) * pace * dt;
    draw(dt);
    kick();
  };
  kick = () => {
    if (calm()) { P = beat; dancer.setCalm(true); for (let i = 0; i < 12; i++) draw(i ? 0.02 : 0); return; }
    if (!raf && visible && !document.hidden) raf = requestAnimationFrame(tick); else if (!visible || document.hidden) last = 0;
  };
  P = scrollY > 10 || calm() ? beat : 0;
  stage.append(canvas);
  resize();
  new ResizeObserver(resize).observe(stage);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }).observe(track);
  document.addEventListener('visibilitychange', () => kick());
  calmQuery.addEventListener('change', () => kick());
  if (matchMedia('(hover: hover)').matches) addEventListener('pointermove', (e) => {
    pointer.yaw = clamp((e.clientX / innerWidth - 0.68) * 0.7, -0.45, 0.3);
    pointer.pitch = clamp((0.35 - e.clientY / innerHeight) * 0.4, -0.2, 0.15);
  }, { passive: true });
  canvas.addEventListener('webglcontextlost', () => { canvas.remove(); stage.classList.add('is-still'); });
  stage.classList.add('is-live');
  api.state = 'live';
  kick();
}
start().catch((e) => { console.warn('ai:', e && e.message); api.state = 'still'; stage.classList.add('is-still'); });
