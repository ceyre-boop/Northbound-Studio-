/* js/home/home.js — everything on the homepage that moves, apart from Buddy.
 *
 *   - the header picks up a backing once the page scrolls under it
 *   - sections arrive once as they come into view; each little product
 *     screen plays once
 *   - THE BOTTLENECK: a picture of work jamming at one narrow point and then
 *     flowing once a system is built around it. It is driven by the scroll
 *     position, so it moves only while the visitor scrolls, and the same
 *     scroll position always draws the same picture.
 *   - live Buddy (js/home/hero-buddy.js) is fetched after the page has
 *     loaded, and only where the head script decided he can run (html.hero3d)
 *
 * With less motion asked for (and no ?motion=full), nothing is hidden or
 * pinned: the sections are simply there and the bottleneck is one still of
 * how it ends.
 */
(function () {
  'use strict';
  var root = document.documentElement;
  var still = !root.classList.contains('motion-full') && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!still) root.classList.add('rv-ready');

  /* ---------------------------------------------------------------- header */
  var head = document.querySelector('.site-head');
  var onScroll = function () { if (head) head.classList.toggle('is-scrolled', scrollY > 24); };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* --------------------------------------------------------------- reveals */
  var REVEAL = '.kicker, .section-title, .section-lede, .tile, .stat, .step, .free-body, .free-list, .founder-media, .founder-body, .handover-wrap > div, .ask';
  var sections = document.querySelectorAll('.section');
  sections.forEach(function (s) {
    s.querySelectorAll(REVEAL).forEach(function (el, i) {
      if (el.parentElement.closest('.rv')) return;
      el.classList.add('rv');
      el.style.setProperty('--i', String(Math.min(i, 6)));
    });
  });
  if ('IntersectionObserver' in window && !still) {
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); seen.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -12% 0px' });
    sections.forEach(function (s) { seen.observe(s); });
    var plays = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-playing'); plays.unobserve(e.target); } });
    }, { threshold: 0.45 });
    document.querySelectorAll('[data-demo]').forEach(function (t) { plays.observe(t); });
  } else {
    sections.forEach(function (s) { s.classList.add('is-in'); });
    document.querySelectorAll('[data-demo]').forEach(function (t) { t.classList.add('is-playing'); });
  }

  /* -------------------------------------------------------- the bottleneck */
  var story = document.querySelector('.story');
  var canvas = story && story.querySelector('.story-canvas');
  if (story && canvas && canvas.getContext) bottleneck(story, canvas);

  function bottleneck(story, canvas) {
    var ctx = canvas.getContext('2d');
    var frame = canvas.parentElement;
    var beats = story.querySelectorAll('.beat');
    if (still) story.classList.add('is-static');

    // --- the simulation, run once, in story units ---------------------------
    // u runs along the flow (0 = where work comes in, 1 = handled), v across
    // it. The gate is at u = .5. p, the scroll progress, is the clock: the
    // whole thing is precomputed for S steps of p, so drawing is a lookup.
    // Shut, the gate lets one piece through every SLOW of p and the rest wait
    // in three rows; at OPEN the rows run straight through the system, and a
    // trickle of new work (TR, not counted) shows it keeps up after.
    var S = 800, OPEN = 0.56, SLOW = 0.042, V = 2.3, VSYS = 3.6, VOUT = 2.9;
    var GATE = 0.5, FRONT = GATE - 0.035, SINK = 0.93, COL = 0.03;
    var BOX = { u0: 0.36, u1: 0.64, v0: 0.14, v1: 0.86 };
    var ROWV = [0.38, 0.5, 0.62], LANEV = [0.3, 0.5, 0.7];
    var MAIN = 66, TR = 14, N = MAIN + TR, PRE = Math.round(0.26 * S);
    var seed = 11;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    var spawn = [], v0 = [], glyph = [], row = [], i;
    for (i = 0; i < MAIN; i++) spawn.push(-0.26 + 0.86 * Math.pow(i / (MAIN - 1), 0.62) + (rnd() - 0.5) * 0.004);
    for (i = 0; i < TR; i++) spawn.push(0.64 + i * 0.024 + (rnd() - 0.5) * 0.008);
    for (i = 0; i < N; i++) { v0.push(0.16 + rnd() * 0.68); glyph.push(Math.floor(rnd() * 4)); row.push(i % 3); }
    var X = new Float32Array((S + 1) * N), Y = new Float32Array((S + 1) * N), K = new Uint8Array((S + 1) * N);
    var DONE = new Uint16Array(S + 1);
    (function simulate() {
      // st: 0 not yet, 1 in a row, 2 through the slit, 3 through the system, 4 handled
      var st = new Uint8Array(N), x = new Float32Array(N), y = new Float32Array(N), moved = new Float32Array(N);
      var rows = [[], [], []], lastOut = -9, done = 0, dp = 1 / S, crawl = V * dp * 0.4;
      for (var s = -PRE; s <= S; s++) {             // it starts before p = 0, so the road is never empty
        var p = s / S, open = p >= OPEN, n, r, k;
        for (n = 0; n < N; n++) if (st[n] === 0 && p >= spawn[n]) { st[n] = 1; x[n] = 0; y[n] = v0[n]; rows[row[n]].push(n); }
        // shut, the gate takes the longest-waiting front of a row every SLOW
        if (!open && p - lastOut >= SLOW) {
          var best = -1;
          for (r = 0; r < 3; r++) { var f = rows[r][0]; if (f !== undefined && x[f] >= FRONT - 0.004 && (best < 0 || spawn[f] < spawn[best])) best = f; }
          if (best >= 0) { rows[row[best]].shift(); st[best] = 2; lastOut = p; }
        }
        for (r = 0; r < 3; r++) {
          var ids = rows[r];
          for (k = 0; k < ids.length; k++) {
            n = ids[k];
            var limit = open ? 9 : FRONT;
            if (k > 0) limit = Math.min(limit, x[ids[k - 1]] - COL);
            // open, each one moves off a moment after the one ahead, like traffic at a green light
            var go = !open || p >= OPEN + 0.01 + k * 0.006 || x[n] < FRONT - COL * (k + 1) - 0.02;
            var nx = go ? Math.min(x[n] + (open && x[n] >= BOX.u0 ? VSYS : V) * dp, Math.max(x[n], limit)) : x[n];
            moved[n] = nx - x[n]; x[n] = nx;
            var ty = open && x[n] > BOX.u0 - 0.03 ? LANEV[r] : ROWV[r];
            y[n] += (ty - y[n]) * Math.min(1, dp * (open ? 14 : 9));
            if (open && x[n] >= BOX.u0) { st[n] = 3; ids.splice(k, 1); k--; }
          }
        }
        for (n = 0; n < N; n++) {
          if (st[n] === 2) { x[n] += V * dp; y[n] += (0.5 - y[n]) * Math.min(1, dp * 22); }
          else if (st[n] === 3) { x[n] += (x[n] < BOX.u1 ? VSYS : VOUT) * dp; y[n] += (LANEV[row[n]] - y[n]) * Math.min(1, dp * 16); }
          if ((st[n] === 2 || st[n] === 3) && x[n] >= SINK) { st[n] = 4; if (n < MAIN) done++; }
        }
        if (s < 0) continue;
        for (n = 0; n < N; n++) {
          var o = s * N + n;
          X[o] = x[n]; Y[o] = y[n];
          // drawn as: 0 not at all, 1 coming in, 2 waiting, 3 through the slit, 4 in the system, 5 out of it
          K[o] = st[n] === 0 || st[n] === 4 ? 0 : st[n] === 1 ? (moved[n] < crawl ? 2 : 1) : st[n] === 2 ? 3 : x[n] < BOX.u1 + 0.01 ? 4 : 5;
        }
        DONE[s] = done;
      }
    })();

    // --- drawing --------------------------------------------------------------
    var W = 0, H = 0, tall = false, dpr = 1, size = 10;
    var P = function (u, v) {
      return tall ? [W * (0.1 + 0.8 * v), H * (0.09 + 0.84 * u)] : [W * (0.04 + 0.92 * u), H * (0.17 + 0.7 * v)];
    };
    var COLORS = { 1: '#9DBAF7', 2: '#6E7684', 3: '#9DBAF7', 4: '#C9BEFF', 5: '#B3A4FF' };
    var sprites = {};
    function sprite(kind, gl) {
      // each kind of card is drawn once and stamped; a glow per card per frame
      // is the one thing that would cost on a slow phone
      var key = kind + ':' + gl + ':' + size + ':' + dpr;
      if (sprites[key]) return sprites[key];
      var glow = kind >= 4 ? 10 : 0, w = size, h = Math.round(size * 0.72), pad = glow + 2;
      var c = document.createElement('canvas');
      c.width = Math.ceil((w + pad * 2) * dpr); c.height = Math.ceil((h + pad * 2) * dpr);
      var g = c.getContext('2d'); g.scale(dpr, dpr);
      if (glow) { g.shadowColor = 'rgba(159,140,255,.9)'; g.shadowBlur = glow; }
      g.fillStyle = COLORS[kind];
      roundRect(g, pad, pad, w, h, Math.max(2, size * 0.18)); g.fill();
      g.shadowBlur = 0;
      // what the work is: a message, an invoice, a booking, a chat
      var L = pad, T = pad, ink = 'rgba(31,34,40,.55)', j;
      g.strokeStyle = ink; g.fillStyle = ink; g.lineWidth = 1;
      g.beginPath();
      if (gl === 0) { g.moveTo(L + w * 0.16, T + h * 0.28); g.lineTo(L + w / 2, T + h * 0.6); g.lineTo(L + w * 0.84, T + h * 0.28); g.stroke(); }
      else if (gl === 1) { for (j = 0; j < 3; j++) { g.moveTo(L + w * 0.2, T + h * (0.3 + j * 0.2)); g.lineTo(L + w * (j === 2 ? 0.5 : 0.8), T + h * (0.3 + j * 0.2)); } g.stroke(); }
      else if (gl === 2) { g.fillRect(L + w * 0.12, T + h * 0.14, w * 0.76, Math.max(1.5, h * 0.2)); for (j = 0; j < 3; j++) g.fillRect(L + w * (0.22 + j * 0.22), T + h * 0.58, 1.5, 1.5); }
      else { for (j = 0; j < 3; j++) g.fillRect(L + w * (0.27 + j * 0.2) - 0.75, T + h * 0.5 - 0.75, 1.5, 1.5); }
      return (sprites[key] = { c: c, w: w + pad * 2, h: h + pad * 2 });
    }
    function roundRect(g, x, y, w, h, r) {
      g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    }
    function line(u0, v0_, u1, v1) { var a = P(u0, v0_), b = P(u1, v1); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    var ease = function (t) { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

    function resize() {
      var r = frame.getBoundingClientRect();
      W = Math.max(1, r.width); H = Math.max(1, r.height); tall = H > W * 1.05;
      frame.classList.toggle('is-tall', tall);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      size = Math.round(Math.min(16, Math.max(9, Math.min(W, H) * 0.03)));
      draw();
    }

    var p = still ? 1 : 0, shownBeat = -1;
    function draw() {
      var s = Math.round(p * S), base = s * N;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      var built = ease((p - 0.48) / 0.1), widen = ease((p - OPEN) / 0.08), jam = ease((p - 0.25) / 0.12) * (1 - widen);

      // the lanes, faint
      ctx.strokeStyle = 'rgba(236,238,242,.05)'; ctx.lineWidth = 1; ctx.setLineDash([2, 7]);
      for (var l = 0; l < 5; l++) line(0, 0.1 + l * 0.2, 1, 0.1 + l * 0.2);
      ctx.setLineDash([]);

      // the system, drawn in around the gate
      if (built > 0) {
        var a = P(BOX.u0, BOX.v0), b = P(BOX.u1, BOX.v1);
        var x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), bw = Math.abs(b[0] - a[0]), bh = Math.abs(b[1] - a[1]);
        ctx.fillStyle = 'rgba(159,140,255,' + (0.09 * built).toFixed(3) + ')';
        roundRect(ctx, x0, y0, bw, bh, 18); ctx.fill();
        var per = 2 * (bw + bh);
        ctx.setLineDash([per * built, per]);
        ctx.strokeStyle = 'rgba(179,164,255,.85)'; ctx.lineWidth = 1.5;
        roundRect(ctx, x0, y0, bw, bh, 18); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(179,164,255,' + (0.28 * widen).toFixed(3) + ')';
        for (var k = 0; k < 3; k++) line(BOX.u0 + 0.02, 0.3 + k * 0.2, BOX.u1 - 0.02, 0.3 + k * 0.2);
      }

      // the gate: two walls and a slit; under strain its edges go amber
      var gap = 0.055 + widen * 0.9;
      ctx.lineCap = 'round'; ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(139,145,156,' + (0.95 * (1 - widen)).toFixed(3) + ')';   // open, the gate is gone
      line(GATE, 0.0, GATE, Math.max(0, 0.5 - gap / 2));
      line(GATE, Math.min(1, 0.5 + gap / 2), GATE, 1.0);
      if (jam > 0.05) {
        ctx.strokeStyle = 'rgba(255,181,71,' + (0.9 * jam).toFixed(3) + ')'; ctx.lineWidth = 4;
        line(GATE, 0.5 - gap / 2 - 0.06, GATE, 0.5 - gap / 2);
        line(GATE, 0.5 + gap / 2, GATE, 0.5 + gap / 2 + 0.06);
      }
      ctx.lineCap = 'butt';

      // the meter at the end: how much got handled
      var done = DONE[s] / MAIN, m0 = P(SINK, 0.15), m1 = P(SINK, 0.85);
      ctx.lineCap = 'round'; ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(236,238,242,.07)';
      ctx.beginPath(); ctx.moveTo(m0[0], m0[1]); ctx.lineTo(m1[0], m1[1]); ctx.stroke();
      if (done > 0) {
        var f = P(SINK, 0.85 - 0.7 * done);
        var grad = ctx.createLinearGradient(m1[0], m1[1], m0[0], m0[1]);
        grad.addColorStop(0, '#9DBAF7'); grad.addColorStop(1, '#B3A4FF');
        ctx.strokeStyle = grad;
        ctx.beginPath(); ctx.moveTo(m1[0], m1[1]); ctx.lineTo(f[0], f[1]); ctx.stroke();
      }
      ctx.lineCap = 'butt';

      // the work
      for (var n = 0; n < N; n++) {
        var kind = K[base + n];
        if (!kind) continue;
        var spr = sprite(kind, glyph[n]), q = P(X[base + n], Y[base + n]);
        var fade = Math.min(1, X[base + n] / 0.05, (SINK - X[base + n]) / 0.04);   // in from the edge, into the meter
        ctx.globalAlpha = Math.max(0, fade);
        ctx.drawImage(spr.c, q[0] - spr.w / 2, q[1] - spr.h / 2, spr.w, spr.h);
      }
      ctx.globalAlpha = 1;

      var beat = p < 0.24 ? 0 : p < 0.48 ? 1 : p < 0.7 ? 2 : 3;
      if (still) beat = 3;
      if (beat !== shownBeat) {
        shownBeat = beat;
        story.setAttribute('data-beat', String(beat));
        beats.forEach(function (b, i) { b.classList.toggle('is-on', still || i === beat); });
      }
    }

    var queued = false;
    function progress() {
      queued = false;
      if (still) return;
      var r = story.getBoundingClientRect(), span = story.offsetHeight - innerHeight;
      var np = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 1;
      if (np !== p) { p = np; draw(); }
    }
    var ask = function () { if (!queued) { queued = true; requestAnimationFrame(progress); } };
    addEventListener('scroll', ask, { passive: true });
    if ('ResizeObserver' in window) new ResizeObserver(function () { resize(); ask(); }).observe(frame);
    else addEventListener('resize', function () { resize(); ask(); });
    resize();
    progress();
  }

  /* ------------------------------------------------------------ live Buddy */
  if (root.classList.contains('hero3d')) {
    var go = function () { import('/js/home/hero-buddy.js').catch(function (e) { console.warn('[hero] live Buddy did not load:', e && e.message); }); };
    var later = function () { if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 1200 }); else setTimeout(go, 150); };
    if (document.readyState === 'complete') later(); else addEventListener('load', later, { once: true });
  }
})();
