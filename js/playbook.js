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
        if (top < innerHeight * 0.55) land(e.target);
        else setTimeout(function () { land(e.target); }, untilNextHalf());
      });
    }, { rootMargin: '0px 0px -6% 0px' });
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
})();
