import { h } from './util.js';

const LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת';
const FLOATS = ['🌍', '🏙️', '🦁', '🌿', '🪨', '👦', '👧', '💼', '⭐'];
const TIPS = [
  'ענו על תשובות ייחודיות: 10 נקודות במקום 5',
  'שלחו את קוד החדר לחברים כדי שיצטרפו',
  'אפשר להוסיף קטגוריות משלכם בהגדרות החדר',
  'לא מוצאים מילה? 💡 רמז מהחנות יעזור',
  'אם האות קשה, הצביעו להגריל אות מחדש 🎲',
  'משימות יומיות נותנות מטבעות 🪙',
  'x2 מכפיל את הנקודות של קטגוריה אחת',
  'אפשר לפסול תשובה שלא נראית נכונה 👎'
];

let overlay = null;
let shownAt = 0;
let hideTimer = null;
let safetyTimer = null;
const MIN_MS = 900;

export function loaderEl(text, opts) {
  const o = opts || {};
  const orbit = h('div', { class: 'ld-orbit' });
  for (let i = 0; i < 8; i++) {
    const a = i * 45;
    orbit.appendChild(h('span', { class: 'ld-l', style: { '--a': a + 'deg', '--d': i * -0.4 + 's' } }, h('b', null, LETTERS[Math.floor(Math.random() * LETTERS.length)])));
  }
  const floats = h('div', { class: 'ld-floats' });
  FLOATS.forEach((e, i) => floats.appendChild(h('span', { class: 'ld-f', style: { '--x': 6 + i * 11 + '%', '--s': 4 + (i % 4) + 's', '--w': i * -0.7 + 's' } }, e)));
  const tip = h('div', { class: 'ld-tip' }, TIPS[Math.floor(Math.random() * TIPS.length)]);
  const title = h('div', { class: 'ld-title' }, text || 'טוענים', h('span', { class: 'ld-dots' }, h('i', null, '.'), h('i', null, '.'), h('i', null, '.')));
  const el = h(
    'div',
    { class: 'ld-scene' },
    floats,
    h('div', { class: 'ld-stage' }, h('div', { class: 'ld-ring r1' }), h('div', { class: 'ld-ring r2' }), orbit, h('div', { class: 'ld-core' }, o.emoji || '🌍')),
    title,
    o.sub ? h('div', { class: 'ld-sub' }, o.sub) : null,
    h('div', { class: 'ld-bar' }, h('i', null)),
    tip
  );
  let n = Math.floor(Math.random() * TIPS.length);
  const iv = setInterval(() => {
    if (!el.isConnected) return clearInterval(iv);
    n = (n + 1) % TIPS.length;
    tip.classList.remove('in');
    void tip.offsetWidth;
    tip.textContent = TIPS[n];
    tip.classList.add('in');
  }, 2600);
  el.setText = t => {
    title.firstChild.textContent = t;
  };
  return el;
}

export function showLoader(text, opts) {
  clearTimeout(hideTimer);
  clearTimeout(safetyTimer);
  if (overlay && overlay.isConnected) {
    overlay.querySelector('.ld-scene').setText(text);
  } else {
    overlay = h('div', { id: 'loader', class: 'loader' }, loaderEl(text, opts));
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay && overlay.classList.add('on'));
    shownAt = Date.now();
  }
  safetyTimer = setTimeout(() => hideLoader(true), 25000);
}

export function isLoading() {
  return !!(overlay && overlay.isConnected);
}

export function hideLoader(force) {
  if (!overlay) return;
  clearTimeout(safetyTimer);
  const wait = force ? 0 : Math.max(0, MIN_MS - (Date.now() - shownAt));
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    const el = overlay;
    overlay = null;
    if (!el) return;
    el.classList.remove('on');
    setTimeout(() => el.remove(), 350);
  }, wait);
}

export function miniLoader(text) {
  return h('div', { class: 'ld-mini' }, h('span', { class: 'ld-spin' }), h('span', null, text || 'טוענים...'));
}
