/* Playbook draft: the page keeps Buddy's time (104 BPM).
 * - Reveals wait for the next beat, so things land on the one.
 * - Every CSS animation named g-* is re-synced to Buddy's own beat count
 *   (window.NB_PB.beat, from js/playbook-buddy.js), so the page and the robot
 *   hit together. Before he loads, the page keeps its own clock.
 * - The quote lands a word per half beat; the receipts count up in beats.
 * - Sizes the reel and wires its pause button. */
(function () {
  var BEAT = 60000 / 104; // ms
  var t0 = performance.now();

  // Beats since the start: Buddy's count when he's dancing, else our own.
  function beatNow() {
    var pb = window.NB_PB;
    if (pb && pb.state === 'live' && typeof pb.beat === 'number') return pb.beat;
    return (performance.now() - t0) / BEAT;
  }
  window.NB_BEAT = beatNow;   // the bottleneck's system box keeps time on it (js/playbook-story.js)
  // Milliseconds until the next half beat.
  function untilNextHalf() {
    var b = beatNow() * 2;
    return (Math.ceil(b) - b) * BEAT / 2;
  }

  // Line every groove animation up with the beat. Their delays are written
  // in beats, so setting one shared clock keeps every offset intact.
  function sync() {
    if (!document.getAnimations) return;
    var ms = beatNow() * BEAT;
    document.getAnimations().forEach(function (a) {
      if (a.animationName && a.animationName.indexOf('g-') === 0 && a.playState !== 'paused') a.currentTime = ms;
    });
  }
  setInterval(sync, 2000);
  document.addEventListener('visibilitychange', sync);
  addEventListener('load', sync);
  // Pick up animations that start later (hover, reveals) on the next sync;
  // and resync the moment Buddy starts dancing.
  var waitBuddy = setInterval(function () {
    if (window.NB_PB && NB_PB.state === 'live') { sync(); clearInterval(waitBuddy); }
  }, 250);
  document.addEventListener('pointerover', function (e) {
    if (e.target.closest && e.target.closest('.btn, .path')) requestAnimationFrame(sync);
  });

  // Number each staggered item so CSS can delay it by half a beat a step.
  document.querySelectorAll('[data-stagger]').forEach(function (list) {
    Array.prototype.forEach.call(list.children, function (li, i) { li.style.setProperty('--i', i); });
  });

  // The quote: one word at a time. Screen readers still get the plain line.
  document.querySelectorAll('.quote p').forEach(function (p) {
    var text = p.textContent.trim(), words = text.split(/\s+/);
    p.textContent = '';
    var sr = document.createElement('span');
    sr.className = 'sr'; sr.textContent = text;
    p.appendChild(sr);
    words.forEach(function (w, i) {
      var s = document.createElement('span');
      s.className = 'w'; s.textContent = w; s.style.setProperty('--i', i);
      s.setAttribute('aria-hidden', 'true');
      p.appendChild(s);
      if (i < words.length - 1) p.appendChild(document.createTextNode(' '));
    });
  });

  // Receipts: count up to the exact figure, a step every half beat, one bar.
  function count(el) {
    var to = +el.getAttribute('data-count'), suffix = el.getAttribute('data-suffix') || '';
    var steps = 8, n = 0;
    el.textContent = '0';
    var id = setInterval(function () {
      n++;
      el.textContent = n >= steps ? to.toLocaleString('en-US') + suffix : Math.round(to * n / steps).toLocaleString('en-US');
      if (n >= steps) clearInterval(id);
    }, BEAT / 2);
  }

  function land(el) {
    el.classList.add('in');
    if (el.classList.contains('entry')) {
      var n = el.querySelector('[data-count]');
      if (n) count(n);
    }
    requestAnimationFrame(sync);
  }

  // Rise once as a section enters view, on the next half beat. Never re-triggers.
  var items = document.querySelectorAll('[data-reveal]');
  var phone = matchMedia('(max-width: 600px)').matches;
  if (!('IntersectionObserver' in window)) {
    items.forEach(function (el) { el.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        // Scrolled past fast (already well up the screen): land now, so the
        // page is never blank behind a quick scroll. Otherwise wait for the beat.
        var top = e.boundingClientRect.top;
        if (phone || top < innerHeight * 0.55) land(e.target);
        else setTimeout(function () { land(e.target); }, untilNextHalf());
      });
    // On a phone, quality first: a section starts landing just before it
    // scrolls in and never waits for the beat, so nothing pops in late.
    }, { rootMargin: phone ? '0px 0px 15% 0px' : '0px 0px -6% 0px' });
    items.forEach(function (el) { io.observe(el); });
  }

  // The reel: each page scrolls to its own foot, so the distance is measured.
  function size() {
    document.querySelectorAll('.screen').forEach(function (s) {
      var img = s.querySelector('img');
      if (!img || !img.complete) return;
      var travel = Math.max(0, img.offsetHeight - s.clientHeight);
      s.firstElementChild.style.setProperty('--travel', travel + 'px');
    });
  }
  document.querySelectorAll('.screen img').forEach(function (img) { img.addEventListener('load', size); });
  addEventListener('resize', size);
  size();

  // The wordmark (header and footer) goes home; already home, it glides to the top.
  document.querySelectorAll('a.head-brand, a.lockup').forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (location.pathname !== '/' && location.pathname !== '/index.html') return;
      e.preventDefault();
      scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      history.replaceState(null, '', '/' + location.search);
    });
  });

  var reel = document.querySelector('.reel');
  var btn = document.querySelector('.reel-pause');
  if (reel && btn) {
    btn.addEventListener('click', function () {
      var paused = reel.classList.toggle('paused');
      btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      btn.setAttribute('aria-label', paused ? 'Play the reel' : 'Pause the reel');
    });
  }

  // The reel is the last thing on the page. Its row drifts left on its own
  // (paused by hover or the button, like the CSS loop it replaces); scrolling
  // down once the page has run out pushes the row further left, forever.
  // Scrolling up is never caught: the page scrolls back up as usual.
  var stage = document.querySelector('.reel-stage');
  var track = document.querySelector('.reel-track');
  if (reel && stage && track && track.children.length > 8) {
    track.style.animation = 'none';
    var calm = matchMedia('(prefers-reduced-motion: reduce)');
    var x = 0, push = 0, last = 0, period = 0, raf = 0, seen = false;
    // One period = one set of eight plus its gap: the 9th screen starts where the 1st did.
    var measure = function () { period = track.children[8].offsetLeft - track.children[0].offsetLeft; };
    var atEnd = function () {
      return innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    };
    var frame = function (t) {
      raf = 0;
      var dt = last ? Math.min(t - last, 64) : 16;
      last = t;
      if (!period) measure();
      var held = reel.classList.contains('paused') || stage.matches(':hover');
      if (!held) x += period / ((calm.matches ? 240 : 140) * 1000) * dt;
      var step = push * (1 - Math.pow(0.86, dt / 16));
      push -= step;
      x += step;
      if (period) x = ((x % period) + period) % period;
      track.style.transform = 'translate3d(' + (-x).toFixed(2) + 'px,0,0)';
      if (seen || Math.abs(push) > 0.5) raf = requestAnimationFrame(frame);
      else last = 0;
    };
    var run = function () { if (!raf) raf = requestAnimationFrame(frame); };
    new IntersectionObserver(function (es) {
      seen = es[0].isIntersecting;
      if (seen) run();
    }).observe(reel);
    addEventListener('resize', function () { period = 0; });

    addEventListener('wheel', function (e) {
      if (e.deltaY <= 0 || e.ctrlKey || !atEnd()) return;
      e.preventDefault();
      push += e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? innerHeight : 1);
      run();
    }, { passive: false });

    var ty = null;
    addEventListener('touchstart', function (e) { ty = e.touches[0].clientY; }, { passive: true });
    addEventListener('touchmove', function (e) {
      if (ty === null) return;
      var y = e.touches[0].clientY, d = ty - y;
      ty = y;
      if (d > 0 && atEnd()) { push += d * 2; run(); }
    }, { passive: true });
    addEventListener('touchend', function () { ty = null; }, { passive: true });

    addEventListener('keydown', function (e) {
      var k = e.key, el = e.target;
      if (k !== 'ArrowDown' && k !== 'PageDown' && !(k === ' ' && !e.shiftKey)) return;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName))) return;
      if (!atEnd()) return;
      e.preventDefault();
      push += k === 'ArrowDown' ? 120 : innerHeight * 0.8;
      run();
    });
  }
})();
