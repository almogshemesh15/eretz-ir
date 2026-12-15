import { h } from './util.js';

const EMOJIS = ['⚽', '🍕', '🦁', '🌴', '🚗', '🎸', '🍉', '🐙'];
const TAGS = ['משחקים עם חברים', 'צוברים מטבעות', 'מתקדמים ברמות', 'מנצחים בטבלה'];
const CATS = ['🦁 חיות', '🏙️ ערים', '🍕 אוכל', '🌍 ארצות', '🎬 סרטים', '⚽ ספורט', '🌴 צמחים', '🚗 כלי רכב', '👑 מפורסמים', '🎵 שירים'];
let played = false;

function rnd(a, b) {
  return a + Math.random() * (b - a);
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

const TIPS = [
  'תשובה ייחודית שווה 10 נקודות, תשובה זהה לאחרים 5',
  'משימות יומיות מחכות לך, שווה לבדוק מה יש היום',
  'המשחק מהיר מחבר אותך לשחקנים מכל העולם',
  'בחנות אפשר לקנות מסגרות, אפקטים ותארים',
  'ככל שעולים ברמה פותחים עוד הישגים',
  'כל יום שנכנסים הבונוס היומי גדל'
];

function greeting() {
  const hr = new Date().getHours();
  if (hr >= 5 && hr < 12) return 'בוקר טוב';
  if (hr >= 12 && hr < 18) return 'צהריים טובים';
  if (hr >= 18 && hr < 22) return 'ערב טוב';
  return 'לילה טוב';
}

export function hubHero(user, onPlay, showPlay) {
  const orbit = h('div', { class: 'au-orbit' }, EMOJIS.map((e, i) => h('i', { style: { '--a': Math.round((360 / EMOJIS.length) * i) + 'deg' } }, h('span', null, e))));
  const tips = h('div', { class: 'hh-tips' }, TIPS.map((t, i) => h('span', { style: { '--k': String(i), '--n': String(TIPS.length) } }, '💡 ' + t)));
  const streak = user.daily && user.daily.streak > 0 ? h('span', { class: 'hh-chip' }, '🔥 ' + user.daily.streak + ' ימי רצף') : null;
  return h(
    'div',
    { class: 'hub-hero' },
    h('div', { class: 'hh-spark s1' }, '✨'),
    h('div', { class: 'hh-spark s2' }, '⭐'),
    h('div', { class: 'hh-spark s3' }, '✨'),
    h('div', { class: 'hh-mascot' }, h('div', { class: 'au-stage mini' }, h('div', { class: 'au-glow' }), h('div', { class: 'au-ring' }), orbit, h('div', { class: 'au-globe' }, '🌍'))),
    h(
      'div',
      { class: 'hh-body' },
      h('div', { class: 'hh-hello' }, greeting() + ', ', h('b', null, user.name), h('span', { class: 'hh-wave' }, ' 👋')),
      tips,
      h('div', { class: 'row', style: { gap: '8px', marginTop: '10px' } }, streak, showPlay ? h('button', { class: 'hh-play', onClick: onPlay }, '▶ משחק חדש') : null)
    )
  );
}
