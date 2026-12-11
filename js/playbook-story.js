/* The bottleneck, ported from the live homepage (js/home/home.js on main) and
 * restyled for the playbook page: paper ground, royal cards, square corners,
 * no glow, no gradient. Same simulation: work arrives, jams at one narrow
 * point, then a system is built around it and the jam clears. Scroll is the
 * clock. Once built, the system's outline keeps Buddy's beat (NB_BEAT, from
 * js/playbook.js), unless Reduce Motion is on.
 * Reduce Motion: the scroll still drives it (nothing moves unless the visitor
 * scrolls), only the beat pulse is dropped. */
(function () {
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var story = document.querySelector('.story');
  var canvas = story && story.querySelector('.story-canvas');
  if (story && canvas && canvas.getContext) bottleneck(story, canvas);

  function bottleneck(story, canvas) {
    var ctx = canvas.getContext('2d');
    var frame = canvas.parentElement;
    var beats = story.querySelectorAll('.beat');
    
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
    var COLORS = { 1: '#1F2D6C', 2: '#9A918B', 3: '#1F2D6C', 4: '#3E55C2', 5: '#1F2D6C' };
    var sprites = {};
    function sprite(kind, gl) {
      // each kind of card is drawn once and stamped; a glow per card per frame
      // is the one thing that would cost on a slow phone
      var key = kind + ':' + gl + ':' + size + ':' + dpr;
      if (sprites[key]) return sprites[key];
      var glow = 0, w = size, h = Math.round(size * 0.72), pad = glow + 2;
      var c = document.createElement('canvas');
      c.width = Math.ceil((w + pad * 2) * dpr); c.height = Math.ceil((h + pad * 2) * dpr);
      var g = c.getContext('2d'); g.scale(dpr, dpr);
            g.fillStyle = COLORS[kind];
      g.fillRect(pad, pad, w, h);
      g.shadowBlur = 0;
      // what the work is: a message, an invoice, a booking, a chat
      var L = pad, T = pad, ink = 'rgba(242,237,230,.9)', j;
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

    var p = 0, shownBeat = -1;
    function draw() {
      var s = Math.round(p * S), base = s * N;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      var built = ease((p - 0.48) / 0.1), widen = ease((p - OPEN) / 0.08), jam = ease((p - 0.25) / 0.12) * (1 - widen);

      // the lanes, faint
      ctx.strokeStyle = 'rgba(36,27,23,.12)'; ctx.lineWidth = 1; ctx.setLineDash([2, 7]);
      for (var l = 0; l < 5; l++) line(0, 0.1 + l * 0.2, 1, 0.1 + l * 0.2);
      ctx.setLineDash([]);

      // the system, drawn in around the gate
      if (built > 0) {
        var a = P(BOX.u0, BOX.v0), b = P(BOX.u1, BOX.v1);
        var x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), bw = Math.abs(b[0] - a[0]), bh = Math.abs(b[1] - a[1]);
        ctx.fillStyle = 'rgba(31,45,108,' + (0.05 * built).toFixed(3) + ')';
        ctx.fillRect(x0, y0, bw, bh);
        var per = 2 * (bw + bh);
        ctx.setLineDash([per * built, per]);
        // once it's built it never stops working: the outline keeps Buddy's beat
        var hit = built >= 1 && !reduced ? Math.max(0, 1 - (window.NB_BEAT ? NB_BEAT() % 1 : 1) * 3) : 0;
        ctx.strokeStyle = 'rgba(31,45,108,' + (0.85 + 0.15 * hit).toFixed(3) + ')'; ctx.lineWidth = 1.5 + 1.5 * hit;
        ctx.strokeRect(x0, y0, bw, bh);
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(31,45,108,' + (0.25 * widen).toFixed(3) + ')';
        for (var k = 0; k < 3; k++) line(BOX.u0 + 0.02, 0.3 + k * 0.2, BOX.u1 - 0.02, 0.3 + k * 0.2);
      }

      // the gate: two walls and a slit; under strain its edges go amber
      var gap = 0.055 + widen * 0.9;
      ctx.lineCap = 'butt'; ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(36,27,23,' + (0.55 * (1 - widen)).toFixed(3) + ')';   // open, the gate is gone
      line(GATE, 0.0, GATE, Math.max(0, 0.5 - gap / 2));
      line(GATE, Math.min(1, 0.5 + gap / 2), GATE, 1.0);
      if (jam > 0.05) {
        ctx.strokeStyle = 'rgba(36,27,23,' + (0.95 * jam).toFixed(3) + ')'; ctx.lineWidth = 7;
        line(GATE, 0.5 - gap / 2 - 0.06, GATE, 0.5 - gap / 2);
        line(GATE, 0.5 + gap / 2, GATE, 0.5 + gap / 2 + 0.06);
      }
      ctx.lineCap = 'butt';

      // the meter at the end: how much got handled
      var done = DONE[s] / MAIN, m0 = P(SINK, 0.15), m1 = P(SINK, 0.85);
      ctx.lineCap = 'butt'; ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(36,27,23,.08)';
      ctx.beginPath(); ctx.moveTo(m0[0], m0[1]); ctx.lineTo(m1[0], m1[1]); ctx.stroke();
      if (done > 0) {
        var f = P(SINK, 0.85 - 0.7 * done);
        ctx.strokeStyle = '#1F2D6C';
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
      if (beat !== shownBeat) {
        shownBeat = beat;
        story.setAttribute('data-beat', String(beat));
        beats.forEach(function (b, i) { b.classList.toggle('is-on', i === beat); });
      }
    }

    var queued = false;
    function progress() {
      queued = false;
      var r = story.getBoundingClientRect(), span = story.offsetHeight - innerHeight;
      var np = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 1;
      if (np !== p) { p = np; draw(); }
    }
    var ask = function () { if (!queued) { queued = true; requestAnimationFrame(progress); } };
    addEventListener('scroll', ask, { passive: true });
    if ('ResizeObserver' in window) new ResizeObserver(function () { resize(); ask(); }).observe(frame);
    else addEventListener('resize', function () { resize(); ask(); });
    // While the built system is on screen, redraw each frame so it keeps time.
    var onScreen = false, raf = 0;
    function tick() { raf = 0; if (!onScreen || reduced || p < 0.58) return; draw(); raf = requestAnimationFrame(tick); }
    var kickTick = function () { if (!raf) raf = requestAnimationFrame(tick); };
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { onScreen = e[0].isIntersecting; kickTick(); }).observe(frame);
    addEventListener('scroll', kickTick, { passive: true });
    resize();
    progress();
  }
})();
