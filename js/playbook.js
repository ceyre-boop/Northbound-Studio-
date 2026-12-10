/* Playbook draft: reveal once, stagger list items, size the reel, pause it. */
(function () {
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Number each staggered item so CSS can delay it by 60 ms a step.
  document.querySelectorAll('[data-stagger]').forEach(function (list) {
    Array.prototype.forEach.call(list.children, function (li, i) { li.style.setProperty('--i', i); });
  });

  // Rise once as a section enters view. Never re-triggers.
  var items = document.querySelectorAll('[data-reveal]');
  if (reduced || !('IntersectionObserver' in window)) {
    items.forEach(function (el) { el.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('in');
        io.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -12% 0px' });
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
