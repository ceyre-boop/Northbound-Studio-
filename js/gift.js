/* js/gift.js — the free-gift form in the hero.
 *
 * Without this script the form still works: it posts to /api/gift and the server answers with a plain page.
 * With it, the form posts in place and shows the server's own answer.
 *
 * The page says "check your email" only when the server says the email was sent (state === 'sent'). The other
 * endings are shown as what they are. Nothing here decides an outcome or shows a success the server didn't report.
 */
(function () {
  var form = document.querySelector('form[data-gift]');
  if (!form || !window.fetch) return;
  var status = form.querySelector('[data-gift-status]');
  var button = form.querySelector('button[type="submit"]');
  var label = button.textContent;

  function say(text, kind) {
    status.textContent = text;
    if (kind) status.setAttribute('data-kind', kind); else status.removeAttribute('data-kind');
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = 'Building your AI…';
    say('Reading your website and training your AI. This takes under a minute; keep this page open.');
    var done = false;
    fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } })
      .then(function (res) { return res.json().then(function (data) { return { res: res, data: data }; }); })
      .then(function (r) {
        if (!r.data || !r.data.ok) throw new Error((r.data && r.data.error) || 'Something went wrong on our side.');
        done = true;
        var box = document.createElement('div');
        box.className = 'gift-done';
        box.setAttribute('role', 'status');
        box.tabIndex = -1;
        var h = document.createElement('h2'), p = document.createElement('p');
        h.textContent = r.data.title;
        p.textContent = r.data.message;
        box.appendChild(h); box.appendChild(p);
        box.style.minHeight = form.offsetHeight + 'px'; // same box, so nothing below it moves
        form.replaceWith(box);
        box.focus({ preventScroll: true });
      })
      .catch(function (err) {
        say((err && err.message && !/Failed to fetch|NetworkError|Load failed|JSON/i.test(err.message) ? err.message : "That didn't go through. Check your connection and try again.") + ' You can also email hello@northbound-dev.com.', 'error');
      })
      .then(function () {
        if (done) return;
        button.disabled = false;
        button.textContent = label;
      });
  });
})();
