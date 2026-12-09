/* js/home/hero-system.js — the hero's system diagram, with Buddy as the system.
 *
 * Work comes in from the left on three dashed lanes, merges, and runs through
 * Buddy's console, at his hands. There it is handled (the card turns from
 * blue to violet) and sent out on one of three lanes to where it belongs:
 * replied, booked or filed. It is the bottleneck story's picture language
 * (same cards, same hairlines, same small caps), run the other way: here
 * nothing jams, because the system is already built.
 *
 * Placed from the same numbers that place Buddy (--hx, --hy, --hk on
 * .hero-stage; see css/home.css), so the console always sits at his hands.
 *
 * When it moves (WCAG 2.2.2: nothing runs on its own for more than five
 * seconds):
 *   - the first 4.6 s after load, easing to a stop
 *   - after that, only while the visitor moves the pointer over the page or
 *     scrolls: the clock advances by how far they moved, and stops with them
 *   - with less motion asked for: one still frame, never a loop
 * Each card that reaches the console sends `nb:handled` on window, which
 * hero-buddy.js uses to catch it, pass it hand to hand and send it out
 * (detail.kind is the lane), with his head following it.
 *
 * Test hooks: window.NB_SYSTEM = { state, frames, handled }; state is
 * still | waiting | intro | moving | settled.
 */
(function () {
  'use strict';
  var hero = document.querySelector('.hero');
  var stage = hero && hero.querySelector('.hero-stage');
  if (!hero || !stage) return;
  var canvas = document.createElement('canvas');
  if (!canvas.getContext) return;
  canvas.className = 'hero-system';
  canvas.setAttribute('aria-hidden', 'true');
  hero.insertBefore(canvas, stage.nextSibling);
  var ctx = canvas.getContext('2d');
  var root = document.documentElement;
  var still = !root.classList.contains('motion-full') && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var api = window.NB_SYSTEM = { state: 'still', frames: 0, handled: 0 };

  // --- the work: deterministic, so a clock value is always the same picture ---
  // Item i enters at time i * GAP - PRE on lane LANE_IN[i], and leaves on the
  // lane for its kind. Kinds: 0 lead -> replied, 1 booking -> booked, 2 billing -> filed.
  var GAP = 0.42, PRE = 6, COUNT = 400;
  var KIND = [0, 1, 0, 2, 1, 0, 2, 0, 1, 1, 0, 2];
  var GLYPH = [0, 2, 3, 1];                 // envelope, booking, chat, invoice (story's glyphs)
  var OUT = [
    { long: 'Lead · replied', short: 'Replied', color: '#9DBAF7' },
    { long: 'Booking · set', short: 'Booked', color: '#B3A4FF' },
    { long: 'Billing · filed', short: 'Filed', color: '#B4B9C2' },
  ];
  var DWELL = 0.32;                         // seconds a card spends being handled

  // --- layout --------------------------------------------------------------
  var W = 1, H = 1, dpr = 1, narrow = false, size = 12, speed = 200;
  var G = null;                             // geometry, rebuilt on resize
  function num(name, fb) { var v = parseFloat(getComputedStyle(stage).getPropertyValue(name)); return isFinite(v) ? v : fb; }

  function layout() {
    var r = hero.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    var sr = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    narrow = W < 700;
    var ppm = num('--hk', 0.4) * sr.height;
    var cx = sr.left - r.left + num('--hx', 0.5) * sr.width;
    var chest = sr.top - r.top + num('--hy', 0.5) * sr.height;
    // The rail is his console: just under his hands, which rest at 1.12 m
    // (buddy-model.js CONSOLE) with the camera level with 1.35 m at his chest.
    var railY = chest + (1.35 - 1.08) * ppm;
    // On a wide screen the work comes in from the gap beside the words, never
    // across them; on a phone he stands above the words, so from the edge.
    var copy = hero.querySelector('.hero-copy');
    var inStart = narrow || !copy ? -30 : copy.getBoundingClientRect().right - r.left + 28;
    var lane = narrow ? 12 : 16, spread = narrow ? 15 : 20;
    var sw = (narrow ? 0.3 : 0.42) * ppm, sh = lane * 2 + 22;
    var st = { x0: cx - sw, x1: cx + sw, y0: railY - sh / 2, y1: railY + sh / 2, cx: cx, cy: railY };
    // the words' left edge, so the first label lines up with the headline
    var h1 = hero.querySelector('h1');
    var edge = h1 ? Math.max(16, h1.getBoundingClientRect().left - r.left) : 24;
    var inEnd = st.x0 - (narrow ? 14 : 40), outStart = st.x1 + (narrow ? 8 : 32);
    // the lanes out stop short of their labels, which sit at the right edge
    ctx.font = FONT;
    var lw = 0;
    for (var o = 0; o < 3; o++) lw = Math.max(lw, textWidth(narrow ? OUT[o].short : OUT[o].long));
    var labelX = W - edge - lw, outEnd = labelX - (narrow ? 8 : 14);
    size = Math.round(narrow ? 10 : Math.min(14, Math.max(10, ppm * 0.036)));
    speed = narrow ? 150 : Math.max(220, W * 0.17);

    // three lanes in, merging to the station's gate; three lanes out, fanning
    var ins = [], outs = [];
    for (var k = 0; k < 3; k++) {
      var y = railY + (k - 1) * lane;
      ins.push(curve([[inStart, y], [Math.max(inStart + 1, inEnd - 90), y], [inEnd - 40, y], [inEnd - 40 + 26, railY + (y - railY) * 0.2], [st.x0, railY]]));
      var yo = railY + (k - 1) * spread, run = Math.max(24, Math.min(64, (outEnd - outStart) * 0.5));
      outs.push(curve([[st.x1, railY], [outStart, railY], [outStart + run * 0.45, railY + (yo - railY) * 0.6], [outStart + run, yo], [outEnd, yo]]));
    }
    G = { inStart: Math.max(inStart, 0), st: st, ins: ins, outs: outs, railY: railY, lane: lane, spread: spread, inEnd: inEnd, outStart: outStart, outEnd: outEnd, edge: edge, labelX: labelX,
          through: curve([[st.x0, railY], [st.x1, railY]]) };
    for (var s in sprites) delete sprites[s];
  }

  // A path: points joined by straight runs, with each inside corner rounded,
  // sampled into a polyline with cumulative lengths.
  function curve(pts) {
    var out = [pts[0]], i, j;
    for (i = 1; i < pts.length - 1; i++) {
      var a = pts[i - 1], b = pts[i], c = pts[i + 1];
      for (j = 0; j <= 10; j++) {
        var t = j / 10, u = 1 - t;
        var p0 = [a[0] + (b[0] - a[0]) * 0.5, a[1] + (b[1] - a[1]) * 0.5], p2 = [b[0] + (c[0] - b[0]) * 0.5, b[1] + (c[1] - b[1]) * 0.5];
        if (i === 1) p0 = a;
        if (i === pts.length - 2) p2 = c;
        out.push([u * u * p0[0] + 2 * u * t * b[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * b[1] + t * t * p2[1]]);
      }
    }
    out.push(pts[pts.length - 1]);
    var len = [0];
    for (i = 1; i < out.length; i++) len.push(len[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]));
    return { p: out, len: len, total: len[len.length - 1] };
  }
  function at(c, d) {
    if (d <= 0) return c.p[0];
    if (d >= c.total) return c.p[c.p.length - 1];
    var lo = 0, hi = c.len.length - 1;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (c.len[m] < d) lo = m; else hi = m; }
    var f = (d - c.len[lo]) / (c.len[hi] - c.len[lo] || 1), a = c.p[lo], b = c.p[hi];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }
  function stroke(c) {
    ctx.beginPath(); ctx.moveTo(c.p[0][0], c.p[0][1]);
    for (var i = 1; i < c.p.length; i++) ctx.lineTo(c.p[i][0], c.p[i][1]);
    ctx.stroke();
  }

  // --- cards: the story's, stamped from sprites ----------------------------
  var sprites = {};
  function sprite(color, gl) {
    var key = color + gl;
    if (sprites[key]) return sprites[key];
    var w = size, h = Math.round(size * 0.72), pad = 2;
    var c = document.createElement('canvas');
    c.width = Math.ceil((w + pad * 2) * dpr); c.height = Math.ceil((h + pad * 2) * dpr);
    var g = c.getContext('2d'); g.scale(dpr, dpr);
    g.fillStyle = color; rr(g, pad, pad, w, h, Math.max(2, size * 0.18)); g.fill();
    var L = pad, T = pad, ink = 'rgba(31,34,40,.55)', j;
    g.strokeStyle = ink; g.fillStyle = ink; g.lineWidth = 1; g.beginPath();
    if (gl === 0) { g.moveTo(L + w * 0.16, T + h * 0.28); g.lineTo(L + w / 2, T + h * 0.6); g.lineTo(L + w * 0.84, T + h * 0.28); g.stroke(); }
    else if (gl === 1) { for (j = 0; j < 3; j++) { g.moveTo(L + w * 0.2, T + h * (0.3 + j * 0.2)); g.lineTo(L + w * (j === 2 ? 0.5 : 0.8), T + h * (0.3 + j * 0.2)); } g.stroke(); }
    else if (gl === 2) { g.fillRect(L + w * 0.12, T + h * 0.14, w * 0.76, Math.max(1.5, h * 0.2)); for (j = 0; j < 3; j++) g.fillRect(L + w * (0.22 + j * 0.22), T + h * 0.58, 1.5, 1.5); }
    else { for (j = 0; j < 3; j++) g.fillRect(L + w * (0.27 + j * 0.2) - 0.75, T + h * 0.5 - 0.75, 1.5, 1.5); }
    return (sprites[key] = { c: c, w: w + pad * 2, h: h + pad * 2 });
  }
  function rr(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function mix(a, b, t) {
    var pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16), o = '#';
    for (var s = 16; s >= 0; s -= 8) { var v = Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t); o += (v < 16 ? '0' : '') + v.toString(16); }
    return o;
  }

  // --- drawing ------------------------------------------------------------------
  var FONT = "500 10.5px 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";
  function label(text, x, y, align, color) {
    ctx.font = FONT; ctx.textAlign = align; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = color;
    var t = text.toUpperCase(), sp = SP, wd = textWidth(text), i;
    var x0 = align === 'right' ? x - wd : align === 'center' ? x - wd / 2 : x;
    ctx.textAlign = 'left';
    for (i = 0; i < t.length; i++) { ctx.fillText(t[i], x0, y); x0 += ctx.measureText(t[i]).width + sp; }
  }
  var SP = 1.6;
  function textWidth(text) {
    ctx.font = FONT;
    var t = text.toUpperCase(), wd = 0;
    for (var i = 0; i < t.length; i++) wd += ctx.measureText(t[i]).width + SP;
    return wd - SP;
  }
  function tick(x, y, dx, dy) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy); ctx.stroke(); }

  var lastHandled = -1;
  function draw(t) {
    if (!G) return;
    var st = G.st, k, i;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = 1;

    // lanes in: dashed, faint, brightening as they near the gate
    ctx.setLineDash([2, 6]);
    for (k = 0; k < 3; k++) { ctx.strokeStyle = 'rgba(236,238,242,.16)'; stroke(G.ins[k]); }
    ctx.setLineDash([]);
    // lanes out: solid, in the colour of what they carry
    for (k = 0; k < 3; k++) { ctx.strokeStyle = hexA(OUT[k].color, 0.32); stroke(G.outs[k]); }
    ctx.strokeStyle = 'rgba(179,164,255,.35)'; stroke(G.through);

    // the station: Buddy's. A precise box with corner ticks.
    var bw = st.x1 - st.x0, bh = st.y1 - st.y0;
    ctx.fillStyle = 'rgba(22,24,29,.62)'; rr(ctx, st.x0, st.y0, bw, bh, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(179,164,255,.75)'; rr(ctx, st.x0 + 0.5, st.y0 + 0.5, bw - 1, bh - 1, 6); ctx.stroke();
    ctx.strokeStyle = 'rgba(236,238,242,.35)';
    var e = 7, o = 5;
    tick(st.x0 - o, st.y0 - o, e, 0); tick(st.x0 - o, st.y0 - o, 0, e);
    tick(st.x1 + o, st.y0 - o, -e, 0); tick(st.x1 + o, st.y0 - o, 0, e);
    tick(st.x0 - o, st.y1 + o, e, 0); tick(st.x0 - o, st.y1 + o, 0, -e);
    tick(st.x1 + o, st.y1 + o, -e, 0); tick(st.x1 + o, st.y1 + o, 0, -e);
    // gate and exit nodes
    ctx.fillStyle = '#B3A4FF';
    ctx.fillRect(st.x0 - 2, st.cy - 2, 4, 4); ctx.fillRect(st.x1 - 2, st.cy - 2, 4, 4);

    // the labels, small caps like the story's
    label('Coming in', narrow ? G.edge : G.inStart, narrow ? G.railY + G.lane + 20 : G.railY - G.lane - 14, 'left', 'rgba(139,145,156,1)');
    label(narrow ? 'Buddy' : 'Buddy · the system', st.cx, st.y1 + 20, 'center', '#B3A4FF');
    for (k = 0; k < 3; k++) {
      var ly = G.railY + (k - 1) * G.spread;
      ctx.fillStyle = hexA(OUT[k].color, 0.9); ctx.fillRect(G.outEnd - 1.5, ly - 1.5, 3, 3);
      label(narrow ? OUT[k].short : OUT[k].long, G.labelX, ly + 3.5, 'left', hexA(OUT[k].color, 0.9));
    }

    // the work
    var handled = 0, hot = 0;
    var first = Math.max(0, Math.floor((t + PRE - 30) / GAP)), last = Math.min(COUNT - 1, Math.ceil((t + PRE) / GAP));
    for (i = first; i <= last; i++) {
      var age = t - (i * GAP - PRE);
      if (age < 0) continue;
      var lane = (i * 7 + (i >> 2)) % 3, kind = KIND[i % KIND.length], gl = GLYPH[(i * 5 + kind) % 4];
      var a = G.ins[lane], b = G.outs[kind];
      var tA = a.total / speed, tS = G.through.total / (speed * 1.6), tB = b.total / speed;
      var q, color, alpha = 1;
      if (age < tA) {
        q = at(a, age * speed); color = '#9DBAF7';
        alpha = Math.min(1, (q[0] - G.inStart + 10) / 50);
      } else if (age < tA + DWELL + tS) {
        var u = Math.max(0, age - tA - DWELL * 0.5);
        q = at(G.through, Math.min(G.through.total, u * speed * 1.6));
        var f = Math.min(1, (age - tA) / (DWELL + tS));
        color = mix('#9DBAF7', OUT[kind].color === '#9DBAF7' ? '#C9BEFF' : OUT[kind].color, f);
        if (age - tA < DWELL) hot = Math.max(hot, 1 - (age - tA) / DWELL);
        handled = Math.max(handled, i);
      } else if (age < tA + DWELL + tS + tB) {
        q = at(b, (age - tA - DWELL - tS) * speed); color = OUT[kind].color;
        alpha = Math.min(1, (G.outEnd - 6 - q[0]) / 30);
      } else continue;
      var spr = sprite(color, gl);
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.drawImage(spr.c, q[0] - spr.w / 2, q[1] - spr.h / 2, spr.w, spr.h);
    }
    ctx.globalAlpha = 1;

    // the station lights as it takes a card
    if (hot > 0) {
      ctx.strokeStyle = 'rgba(201,190,255,' + (0.55 * hot).toFixed(3) + ')';
      rr(ctx, st.x0 - 2.5, st.y0 - 2.5, bw + 5, bh + 5, 8); ctx.stroke();
    }
    if (handled > lastHandled && lastHandled >= 0 && !still) {
      api.handled++;
      try { dispatchEvent(new CustomEvent('nb:handled', { detail: { kind: KIND[handled % KIND.length] } })); } catch (err) {}
    }
    lastHandled = Math.max(lastHandled, handled);
    api.frames++;
  }
  function hexA(hex, a) { var p = parseInt(hex.slice(1), 16); return 'rgba(' + (p >> 16) + ',' + ((p >> 8) & 255) + ',' + (p & 255) + ',' + a + ')'; }

  // --- the clock ----------------------------------------------------------------
  // `clock` is what is drawn; `goal` is where it is headed. The intro moves the
  // goal on its own for INTRO seconds, easing out; after that only the visitor
  // moves it.
  var INTRO = 4.6, START = 3.2, RUN = 3.4;   // RUN: seconds of work the intro shows
  var clock = START, goal = START, introAt = -1, raf = 0, prev = 0, visible = true;
  function introGoal(now) {
    var s = (now - introAt) / 1000;
    var u = Math.min(1, s / INTRO);
    return START + RUN * (1 - Math.pow(1 - u, 3));
  }
  function loop(now) {
    raf = 0;
    var dt = Math.min(0.05, Math.max(0, (now - prev) / 1000)); prev = now;
    var intro = introAt >= 0 && now - introAt < INTRO * 1000;
    if (introAt >= 0) goal = Math.max(goal, introGoal(now));
    clock += (goal - clock) * (1 - Math.exp(-dt * 6));
    if (Math.abs(goal - clock) < 1e-3) clock = goal;
    draw(clock);
    var moving = intro || clock !== goal;
    if (api.state !== 'waiting') api.state = moving ? (intro ? 'intro' : 'moving') : 'settled';
    if (moving && visible) { raf = requestAnimationFrame(loop); }
  }
  function kick() { if (!raf && !still && visible && !document.hidden) { prev = performance.now(); raf = requestAnimationFrame(loop); } }

  function resize() { layout(); draw(clock); }
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(hero); else addEventListener('resize', resize);
  resize();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { draw(clock); });

  if (still) { api.state = 'still'; return; }
  api.state = 'waiting';                    // until the intro starts, just after load

  // the visitor drives it after the intro: a pixel of pointer travel or scroll
  // is a few milliseconds of work
  var lp = null, lastY = scrollY;
  addEventListener('pointermove', function (e) {
    if (lp) goal += Math.min(0.25, (Math.abs(e.clientX - lp[0]) + Math.abs(e.clientY - lp[1])) * 0.0026);
    lp = [e.clientX, e.clientY];
    kick();
  }, { passive: true });
  addEventListener('scroll', function () {
    goal += Math.min(0.4, Math.abs(scrollY - lastY) * 0.004); lastY = scrollY;
    kick();
  }, { passive: true });
  new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) kick(); }).observe(hero);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) kick(); });

  var begin = function () {
    if (scrollY < innerHeight * 0.5) { introAt = performance.now(); api.state = 'intro'; kick(); }
    else api.state = 'settled';             // arrived mid-page: no intro behind their back
  };
  if (document.readyState === 'complete') setTimeout(begin, 400); else addEventListener('load', function () { setTimeout(begin, 400); }, { once: true });
})();
