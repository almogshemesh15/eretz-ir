import { h } from './util.js';

const LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת';
const EMOJIS = ['⚽', '🍕', '🦁', '🌴', '🚗', '🎸', '🍉', '🐙'];
const TAGS = ['משחקים עם חברים', 'צוברים מטבעות', 'מתקדמים ברמות', 'מנצחים בטבלה'];
const CATS = ['🦁 חיות', '🏙️ ערים', '🍕 אוכל', '🌍 ארצות', '🎬 סרטים', '⚽ ספורט', '🌴 צמחים', '🚗 כלי רכב', '👑 מפורסמים', '🎵 שירים'];
let played = false;

function rnd(a, b) {
  return a + Math.random() * (b - a);
}

export function authScene() {
  const el = h('div', { class: 'au-scene', 'aria-hidden': 'true' });
  el.appendChild(h('div', { class: 'au-blob b1' }));
  el.appendChild(h('div', { class: 'au-blob b2' }));
  el.appendChild(h('div', { class: 'au-blob b3' }));
  for (let i = 0; i < 18; i++) {
    el.appendChild(
      h('span', { class: 'au-letter', style: { '--x': rnd(0, 96).toFixed(1) + '%', '--s': rnd(1.6, 4.2).toFixed(2) + 'rem', '--t': rnd(9, 16).toFixed(1) + 's', '--d': (-rnd(0, 14)).toFixed(1) + 's', '--r': Math.round(rnd(-140, 140)) + 'deg' } }, LETTERS[Math.floor(Math.random() * LETTERS.length)])
    );
  }
  return el;
}

export function authHero() {
  const first = !played;
  played = true;
  const word = (text, cls, offset) => h('span', { class: 'au-word ' + cls }, Array.from(text).map((ch, i) => h('span', { style: { '--i': String(offset + i) } }, ch)));
  const orbit = h('div', { class: 'au-orbit' }, EMOJIS.map((e, i) => h('i', { style: { '--a': Math.round((360 / EMOJIS.length) * i) + 'deg' } }, h('span', null, e))));
  const tags = h('div', { class: 'au-tags' }, TAGS.map((t, i) => h('span', { style: { '--k': String(i) } }, t)));
  return h(
    'div',
    { class: 'au-hero' + (first ? '' : ' still') },
    h('div', { class: 'au-stage' }, h('div', { class: 'au-glow' }), h('div', { class: 'au-ring' }), orbit, h('div', { class: 'au-globe' }, '🌍')),
    h('div', { class: 'au-logo', dir: 'rtl' }, word('ארץ', 'w1', 0), word('עיר', 'w2', 3)),
    tags
  );
}

export function authMarquee() {
  const row = CATS.concat(CATS).map(c => h('span', { class: 'au-chip' }, c));
  return h('div', { class: 'au-marquee', 'aria-hidden': 'true' }, h('div', { class: 'au-track' }, row));
}
