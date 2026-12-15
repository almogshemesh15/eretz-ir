import { h } from './util.js';

const LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת';
const EMOJIS = ['🌍', '🦁', '🍕', '⚽', '🌴', '🚗', '🎸', '🍉', '🐙', '🏙️', '👑', '🎬'];

function rnd(a, b) {
  return a + Math.random() * (b - a);
}

export function startAmbient() {
  const bg = document.getElementById('bg');
  if (!bg || bg.dataset.ready) return;
  bg.dataset.ready = '1';
  bg.appendChild(h('div', { class: 'amb-blob b1' }));
  bg.appendChild(h('div', { class: 'amb-blob b2' }));
  bg.appendChild(h('div', { class: 'amb-blob b3' }));
  for (let i = 0; i < 16; i++) {
    bg.appendChild(
      h('span', { class: 'amb-letter', style: { '--x': rnd(0, 96).toFixed(1) + '%', '--s': rnd(1.8, 4.6).toFixed(2) + 'rem', '--t': rnd(12, 22).toFixed(1) + 's', '--d': (-rnd(0, 22)).toFixed(1) + 's', '--r': Math.round(rnd(-150, 150)) + 'deg' } }, LETTERS[Math.floor(Math.random() * LETTERS.length)])
    );
  }
  for (let i = 0; i < 7; i++) {
    bg.appendChild(
      h('span', { class: 'amb-emoji', style: { '--x': rnd(2, 94).toFixed(1) + '%', '--s': rnd(1.3, 2.2).toFixed(2) + 'rem', '--t': rnd(18, 30).toFixed(1) + 's', '--d': (-rnd(0, 30)).toFixed(1) + 's', '--w': rnd(10, 40).toFixed(0) + 'px' } }, EMOJIS[Math.floor(Math.random() * EMOJIS.length)])
    );
  }
}
