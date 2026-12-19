/* js/desk-screen.js — what is on Buddy's monitor (desk.html).
 *
 * One 2D canvas, three things to show: sample websites scrolling past, an
 * example inbox being sorted, an example clip going out to seven apps. Plain
 * shapes and big type, because on a phone the whole monitor is 180 px wide.
 * Everything on it is marked as a sample or an example.
 * Calm (Reduce Motion) still plays, so the websites always scroll; a new pick
 * just cuts in instead of sliding up.
 *
 *   const s = createScreen({ small, calm });
 *   s.canvas, s.show(i), s.draw(beat) -> true when the picture changed
 */
const W = 1024, H = 640;
const PAPER = '#F2EDE6', INK = '#241B17', ROYAL = '#1F2D6C', SOFT = 'rgba(36,27,23,.14)', MUTED = 'rgba(36,27,23,.62)';
const DESIGNS = [['ember', 'Restaurant'], ['ironworks', 'Gym'], ['petal', 'Florist'], ['halewren', 'Law firm'], ['sprouts', 'Preschool'], ['sunset', 'Roofer']];
const SITE_BEATS = 14;

const clamp = (v) => Math.min(1, Math.max(0, v));
const ease = (x) => { x = clamp(x); return 1 - (1 - x) ** 3; };
const inOut = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };

export function createScreen({ small = false, calm = false } = {}) {
  const k = small ? 0.625 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = W * k; canvas.height = H * k;
  const g = canvas.getContext('2d');
  g.scale(k, k);
  let at = 0, from = -1, since = 0, switched = -99, now = 0, dirty = true, drawn = -1, still = calm;
  const pics = DESIGNS.map(([name]) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => { dirty = true; };
    return { im, src: `/brand/reel/${name}.webp` };
  });
  const need = (i) => { const p = pics[i % pics.length]; if (!p.im.src) p.im.src = p.src; return p.im; };

  const text = (s, x, y, size, { color = INK, font = 'sans', weight = 600, align = 'left' } = {}) => {
    g.font = font === 'brick' ? `${size}px "Brick Sans", sans-serif` : `${weight} ${size}px Montserrat, sans-serif`;
    g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic';
    g.fillText(s, x, y);
  };
  const box = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const bar = (title, note) => {
    box(0, 0, W, 92, ROYAL);
    text(title, 40, 70, 64, { font: 'brick', color: PAPER });
    text(note, W - 40, 61, 36, { color: PAPER, align: 'right' });
  };
  const tick = (x, y, s, c) => {
    g.strokeStyle = c; g.lineWidth = s * 0.2; g.lineCap = 'butt'; g.lineJoin = 'miter';
    g.beginPath(); g.moveTo(x - s * 0.45, y); g.lineTo(x - s * 0.1, y + s * 0.35); g.lineTo(x + s * 0.5, y - s * 0.4); g.stroke();
  };

  // One design at a time: it drops in, scrolls to the bottom in three goes, and the next one comes.
  function site(i, t, y0) {
    const im = need(i), top = 92, view = H - top;
    g.save(); g.beginPath(); g.rect(0, top, W, view); g.clip();
    box(0, top + y0, W, view, PAPER);
    if (im.complete && im.naturalWidth) {
      const h = im.naturalHeight * W / im.naturalWidth, room = Math.max(0, h - view);
      const p = (inOut((t - 3) / 1.6) + inOut((t - 6.2) / 1.6) + inOut((t - 9.4) / 1.6)) / 3;
      g.drawImage(im, 0, top + y0 - room * p, W, h);
    }
    g.restore();
  }
  function websites(t) {
    const n = Math.floor(t / SITE_BEATS), p = t - n * SITE_BEATS;
    need(n + 1);
    const inn = ease(p / 1.2);
    if (n > 0 && inn < 1) site(n - 1, SITE_BEATS, 0);
    site(n, p, n > 0 ? (1 - inn) * (H - 92) : 0);
    bar('WEBSITES', `Sample: ${DESIGNS[n % DESIGNS.length][1].toLowerCase()}`);
  }

  // Mail lands, gets its label, gets its draft. One of them is for a person.
  const MAIL = [['Can I get a quote?', 'Quote'], ['Move my Tuesday visit', 'Booking'], ['Invoice question', 'Billing'], ['Something went wrong', 'You']];
  function inbox(t) {
    box(0, 0, W, H, PAPER);
    t %= 24;
    const gap = 137;
    MAIL.forEach(([subject, tag], i) => {
      const a = ease((t - 0.4 - i) / 0.9), y = 92 + i * gap + (1 - a) * 60;
      if (a <= 0) return;
      const person = tag === 'You', label = t >= 5 + i, draft = t >= 10 + i * 1.5;
      g.globalAlpha = a;
      box(0, y + gap - 2, W, 2, SOFT);
      text(subject, 40, y + 62, 40, { weight: 700 });
      text(draft ? (person ? 'Left for you to answer' : 'Reply drafted') : 'New', 40, y + 108, 30, { color: draft ? ROYAL : MUTED });
      if (draft && !person) tick(296, y + 97, 22, ROYAL);
      if (label) {
        const s = ease((t - 5 - i) / 0.5), w = 210;
        box(W - 40 - w * s, y + 36, w * s, 66, person ? INK : ROYAL);
        if (s > 0.7) text(tag, W - 40 - w / 2, y + 80, 32, { color: PAPER, align: 'center', weight: 700 });
      }
      g.globalAlpha = 1;
    });
    bar('INBOX', 'Example');
  }

  // One clip on the left, seven apps on the right, filling up on the beat.
  function social(t) {
    box(0, 0, W, H, PAPER);
    t %= 20;
    box(56, 142, 250, 446, ROYAL);
    g.fillStyle = PAPER; g.beginPath(); g.moveTo(150, 310); g.lineTo(150, 420); g.lineTo(236, 365); g.fill();
    let done = 0;
    for (let i = 0; i < 7; i++) {
      const c = i % 4, r = Math.floor(i / 4), x = 368 + c * 154, y = 142 + r * 154, p = clamp((t - 2 - i) / 0.8);
      box(x, y, 130, 130, SOFT);
      if (p > 0) { const s = 130 * ease(p); box(x, y + 130 - s, 130, s, ROYAL); }
      if (p >= 1) { tick(x + 65, y + 66, 54, PAPER); done++; }
    }
    text(`${done} of 7 apps`, 368, 542, 62, { font: 'brick' });
    text('One upload.', 368, 586, 32, { color: MUTED });
    bar('SOCIAL', 'Example');
  }
  const VIEWS = [websites, inbox, social], REST = [5, 18, 12];

  function show(i) {
    if (i === at && now - since > 1) { since = now; dirty = true; return; }
    if (i === at) return;
    from = at; at = i; switched = now; since = now; dirty = true;
  }
  function draw(beat) {
    now = beat;
    if (beat - drawn < 0.05 && !dirty) return false;      // about 35 a second
    drawn = beat; dirty = false;
    const p = ease((beat - switched) / 0.8);
    if (!still && from >= 0 && p < 1) {
      // The old one slides up and off, the new one comes up under it.
      g.save(); g.translate(0, -p * H); VIEWS[from](REST[from]); g.restore();
      g.save(); g.translate(0, (1 - p) * H); VIEWS[at](beat - since); g.restore();
    } else VIEWS[at](beat - since);
    return true;
  }
  return {
    canvas, show, draw,
    get at() { return at; },
    setCalm(on) { still = on; dirty = true; },
    refresh() { dirty = true; },
  };
}
