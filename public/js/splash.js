import { h } from './util.js';

const LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת';
const EMOJIS = ['⚽', '🍕', '🦁', '🌴', '🚗', '🎸', '🍉', '🐙', '🏙️', '👑'];
const KEY = 'eretz-splash-seen';

function rnd(a, b) {
  return a + Math.random() * (b - a);
}

function wordEl(text, cls, offset) {
  return h('div', { class: 'sp-word ' + cls }, Array.from(text).map((ch, i) => h('span', { style: { '--i': String(offset + i) } }, ch)));
}

export function showSplash() {
  let seen = false;
  try {
    seen = sessionStorage.getItem(KEY) === '1';
  } catch (e) {
    seen = false;
  }
  if (seen) return;
  try {
    sessionStorage.setItem(KEY, '1');
  } catch (e) {
    seen = false;
  }
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dur = reduce ? 900 : 3600;
  const el = h('div', { id: 'splash', role: 'presentation', style: { '--dur': dur + 'ms' } });
  el.appendChild(h('div', { class: 'sp-blob b1' }));
  el.appendChild(h('div', { class: 'sp-blob b2' }));
  el.appendChild(h('div', { class: 'sp-blob b3' }));
  for (let i = 0; i < 26; i++) {
    el.appendChild(
      h(
        'span',
        {
          class: 'sp-letter',
          style: { '--x': rnd(0, 96).toFixed(1) + '%', '--s': rnd(1.6, 4.6).toFixed(2) + 'rem', '--t': rnd(7, 13).toFixed(1) + 's', '--d': (-rnd(0, 12)).toFixed(1) + 's', '--r': Math.round(rnd(-160, 160)) + 'deg' }
        },
        LETTERS[Math.floor(Math.random() * LETTERS.length)]
      )
    );
  }
  for (let i = 0; i < 18; i++) {
    el.appendChild(h('span', { class: 'sp-star', style: { '--x': rnd(2, 98).toFixed(1) + '%', '--y': rnd(3, 97).toFixed(1) + '%', '--d': rnd(0, 3).toFixed(2) + 's', '--s': rnd(3, 7).toFixed(1) + 'px' } }));
  }
  const orbit = h('div', { class: 'sp-orbit' }, EMOJIS.map((e, i) => h('i', { style: { '--a': Math.round((360 / EMOJIS.length) * i) + 'deg' } }, h('span', null, e))));
  el.appendChild(
    h(
      'div',
      { class: 'sp-stage' },
      h('div', { class: 'sp-glow' }),
      h('div', { class: 'sp-ring' }),
      orbit,
      h('div', { class: 'sp-globe' }, '🌍')
    )
  );
  el.appendChild(h('div', { class: 'sp-logo', dir: 'rtl' }, wordEl('ארץ', 'w1', 0), wordEl('עיר', 'w2', 3)));
  el.appendChild(h('div', { class: 'sp-tag' }, 'משחקים · צוברים · מנצחים'));
  el.appendChild(h('div', { class: 'sp-bar' }, h('i')));
  el.appendChild(h('div', { class: 'sp-hint' }, 'לחצו כדי להמשיך'));
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    el.classList.add('out');
    setTimeout(() => el.remove(), 700);
    window.removeEventListener('keydown', onKey);
  };
  const onKey = () => close();
  el.addEventListener('click', close);
  window.addEventListener('keydown', onKey);
  document.body.appendChild(el);
  setTimeout(close, dur);
}
