import { h, clear, sfx, toast, modal, confetti } from './util.js';
import { app, auth } from './state.js';
import { api } from './net.js';
import { avatarEl, nameEl, levelPill } from './ui.js';

const root = document.getElementById('app');
const OWNER_EMAIL = 'almogshemesh11@gmail.com';

const TABS = [
  ['play', '🎮', 'משחק'],
  ['quests', '📋', 'משימות'],
  ['shop', '🛒', 'חנות וארון'],
  ['ach', '🏅', 'הישגים'],
  ['board', '🏆', 'מובילים']
];

let ownerTimer = null;

export function stopOwnerPoll() {
  if (ownerTimer) clearInterval(ownerTimer);
  ownerTimer = null;
}

function netSend(msg) {
  if (!app.conn.send(msg)) toast('אין חיבור לשרת, מנסים להתחבר מחדש...', 'warn');
}

export function renderLoading(text) {
  stopOwnerPoll();
  app.screen = 'loading';
  clear(root);
  root.appendChild(h('div', { class: 'big-center' }, h('div', { class: 'letter-big spin' }, '?'), h('h2', null, text || 'טוענים...')));
}

export function renderAuth(note) {
  stopOwnerPoll();
  app.screen = 'auth';
  clear(root);
  const mode = app.authMode;
  const email = h('input', { type: 'email', class: 'ltr', placeholder: 'אימייל', autocomplete: 'email', dir: 'ltr' });
  const name = h('input', { type: 'text', maxlength: '14', placeholder: 'שם שיוצג במשחק', autocomplete: 'nickname' });
  const pass = h('input', { type: 'password', placeholder: 'סיסמה (לפחות 6 תווים)', autocomplete: mode === 'login' ? 'current-password' : 'new-password', dir: 'ltr' });
  const ownerCode = h('input', { type: 'password', placeholder: 'קוד Owner', autocomplete: 'off', dir: 'ltr' });
  const ownerRow = h('div', { class: 'field-block', hidden: true }, h('div', { class: 'muted small' }, 'האימייל הזה שמור למנהל האתר. נדרש קוד Owner'), ownerCode);
  const msg = h('div', { class: 'form-msg', role: 'alert' }, note || '');
  const submit = h('button', { class: 'btn primary big block' }, mode === 'login' ? 'התחברות' : 'יצירת חשבון');
  const checkOwner = () => {
    ownerRow.hidden = !(mode === 'register' && email.value.trim().toLowerCase() === OWNER_EMAIL);
  };
  email.addEventListener('input', checkOwner);
  const go = async () => {
    msg.textContent = '';
    const body = { email: email.value.trim(), password: pass.value };
    if (mode === 'register') {
      body.name = name.value.trim();
      if (!ownerRow.hidden) body.ownerCode = ownerCode.value;
    }
    if (!body.email || !body.password) {
      msg.textContent = 'יש למלא אימייל וסיסמה';
      return;
    }
    submit.disabled = true;
    let res;
    try {
      res = await api(mode === 'login' ? '/api/login' : '/api/register', body);
    } catch (e) {
      res = { status: 0, error: 'אין חיבור לשרת. נסו שוב בעוד רגע' };
    }
    submit.disabled = false;
    if (res.status === 200 && res.token) {
      auth.set(res.token);
      renderLoading('מתחברים...');
      app.conn.stop();
      app.conn.retry = 0;
      app.conn.start();
      return;
    }
    if (res.needOwnerCode) ownerRow.hidden = false;
    msg.textContent = res.error || 'משהו השתבש, נסו שוב';
  };
  submit.addEventListener('click', go);
  for (const i of [email, name, pass, ownerCode]) {
    i.addEventListener('keydown', e => {
      if (e.key === 'Enter') go();
    });
  }
  root.appendChild(
    h(
      'div',
      { class: 'auth-wrap' },
      h('div', { class: 'hero' }, h('span', { class: 'globe' }, '🌍'), h('div', { class: 'logo' }, h('span', null, 'ארץ'), h('span', null, 'עיר')), h('p', { class: 'muted' }, 'משחקים עם חברים, צוברים מטבעות ומתקדמים ברמות')),
      h(
        'div',
        { class: 'card' },
        h(
          'div',
          { class: 'tabs two' },
          h('button', { class: 'tab' + (mode === 'login' ? ' on' : ''), onClick: () => ((app.authMode = 'login'), renderAuth()) }, 'התחברות'),
          h('button', { class: 'tab' + (mode === 'register' ? ' on' : ''), onClick: () => ((app.authMode = 'register'), renderAuth()) }, 'הרשמה')
        ),
        h('div', { class: 'form-stack' }, email, mode === 'register' ? name : null, pass, ownerRow, msg, submit)
      ),
      mode === 'register' ? h('div', { class: 'center muted small' }, 'מתחילים עם 100 מטבעות במתנה 🎁') : null
    )
  );
  email.focus();
}

export function logout() {
  try {
    app.conn.send({ type: 'leaveRoom' });
  } catch (e) {
    app.state = null;
  }
  auth.clear();
  app.conn.stop();
  app.user = null;
  renderAuth();
}

function xpBar(u) {
  const span = Math.max(1, u.xpTo - u.xpFrom);
  const pct = Math.max(0, Math.min(100, ((u.xp - u.xpFrom) / span) * 100));
  return h('div', { class: 'xp' }, h('div', { class: 'xpbar' }, h('i', { style: { width: pct + '%' } })), h('div', { class: 'xp-txt' }, u.xp - u.xpFrom + ' / ' + span + ' ניסיון'));
}

function renameModal() {
  const u = app.user;
  const input = h('input', { type: 'text', maxlength: '14', value: u.name });
  modal('שינוי שם', input, close => [
    h('button', { class: 'btn', onClick: close }, 'ביטול'),
    h(
      'button',
      {
        class: 'btn primary',
        onClick: () => {
          const v = input.value.trim();
          if (v.length < 2) return toast('השם קצר מדי', 'warn');
          netSend({ type: 'profile', name: v });
          close();
        }
      },
      'שמירה'
    )
  ]);
}

function profileCard() {
  const u = app.user;
  const p = { id: u.uid, name: u.name, emoji: u.avatar, frame: u.equipped.frame, fx: u.equipped.fx };
  const card = h(
    'div',
    { class: 'card prof-card' },
    h(
      'div',
      { class: 'row', style: { flexWrap: 'nowrap', alignItems: 'center' } },
      avatarEl(p, 'lg'),
      h(
        'div',
        { class: 'grow', style: { minWidth: 0 } },
        h('div', { class: 'prof-name' }, nameEl(p), h('button', { class: 'icon-mini', title: 'שינוי שם', onClick: renameModal }, '✏️')),
        u.equipped.title ? h('div', { class: 'muted small' }, u.equipped.title) : null,
        h('div', { class: 'row', style: { gap: '8px', marginTop: '4px' } }, levelPill(u.level), h('span', { class: 'coin-chip' }, '🪙 ' + u.coins), u.boostGames > 0 ? h('span', { class: 'boost-chip' }, '⚡ בוסט ' + u.boostGames) : null)
      )
    ),
    xpBar(u)
  );
  if (u.daily.canClaim) {
    card.appendChild(
      h(
        'button',
        {
          class: 'btn ok big block',
          style: { marginTop: '12px' },
          onClick: () => {
            sfx.click();
            netSend({ type: 'claimDaily' });
          }
        },
        '🎁 בונוס יומי: +' + u.daily.next + ' מטבעות'
      )
    );
  }
  return card;
}

function playPanel() {
  const code = h('input', {
    type: 'text',
    class: 'code-input ltr',
    maxlength: '4',
    placeholder: 'קוד חדר',
    value: app.prefill || '',
    autocomplete: 'off',
    autocapitalize: 'characters',
    onInput: e => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
    },
    onKeydown: e => {
      if (e.key === 'Enter') join();
    }
  });
  const join = () => {
    const v = code.value.trim();
    if (v.length !== 4) return toast('קוד החדר הוא 4 אותיות באנגלית', 'warn');
    app.prefill = '';
    netSend({ type: 'joinRoom', code: v });
  };
  return h(
    'div',
    null,
    h(
      'div',
      { class: 'card' },
      h('h3', null, '🎮 איך משחקים?'),
      h(
        'div',
        { class: 'mode-grid' },
        h('button', { class: 'mode friends', onClick: () => netSend({ type: 'createRoom', mode: 'friends' }) }, h('span', { class: 'ic' }, '👥'), h('b', null, 'משחק עם חברים'), h('span', { class: 'sub' }, 'פותחים חדר ושולחים קוד · מלוא הרווח')),
        h('button', { class: 'mode world', onClick: () => netSend({ type: 'quickPlay' }) }, h('span', { class: 'ic' }, '🌍'), h('b', null, 'משחק מהיר'), h('span', { class: 'sub' }, 'משחקים נגד אנשים מכל העולם')),
        h('button', { class: 'mode bots', onClick: () => netSend({ type: 'createRoom', mode: 'bots' }) }, h('span', { class: 'ic' }, '🤖'), h('b', null, 'נגד בוטים'), h('span', { class: 'sub' }, 'אימון בלי חברים · 40% מהרווח'))
      )
    ),
    h('div', { class: 'card' }, h('h3', null, '🔑 יש לך קוד מחבר?'), h('div', { class: 'row' }, h('div', { class: 'grow' }, code), h('button', { class: 'btn accent big', onClick: join }, 'הצטרפות')))
  );
}

function questsPanel() {
  const u = app.user;
  const box = h('div', { class: 'card' }, h('h3', null, '📋 משימות להיום'), h('div', { class: 'muted small' }, 'המשימות מתחדשות כל יום'));
  for (const q of u.quests) {
    const pct = Math.round((q.progress / q.goal) * 100);
    const done = q.progress >= q.goal;
    box.appendChild(
      h(
        'div',
        { class: 'quest' + (q.claimed ? ' claimed' : '') },
        h('div', { class: 'grow' }, h('div', { style: { fontWeight: 700 } }, q.text), h('div', { class: 'xpbar thin' }, h('i', { style: { width: pct + '%' } })), h('div', { class: 'muted small' }, q.progress + ' / ' + q.goal)),
        q.claimed
          ? h('span', { class: 'badge ok' }, '✓ נאסף')
          : h(
              'button',
              {
                class: 'btn tiny ' + (done ? 'ok' : ''),
                disabled: !done,
                onClick: () => netSend({ type: 'claimQuest', id: q.id })
              },
              '🪙 ' + q.reward
            )
      )
    );
  }
  const cap = h('div', { class: 'card' }, h('h3', null, '🪙 רווח מהמשחקים היום'), h('div', { class: 'xpbar' }, h('i', { style: { width: Math.min(100, (u.earnedToday / u.dailyCap) * 100) + '%' } })), h('div', { class: 'muted small', style: { marginTop: '6px' } }, u.earnedToday + ' מתוך ' + u.dailyCap + ' מטבעות (תקרה יומית). בונוסים ומשימות לא נספרים'));
  const tips = h('div', { class: 'card' }, h('h3', null, '💡 איך מרוויחים יותר?'), h('ul', { class: 'tips' }, h('li', null, 'ניצחון נותן +25 מטבעות, מקום שני +10'), h('li', null, 'כל 4 נקודות במשחק שוות מטבע'), h('li', null, 'משחק נגד בוטים נותן 40% מהרווח הרגיל'), h('li', null, 'בונוס יומי עולה ככל שמתחברים ברצף')));
  return h('div', null, box, cap, tips);
}

function shopItemCard(kind, offer, ownedFlag, equippedFlag, preview, title, sub) {
  const u = app.user;
  const locked = offer.level && u.level < offer.level && !ownedFlag;
  let action;
  if (equippedFlag) action = h('button', { class: 'btn tiny', onClick: () => netSend({ type: 'equip', kind, id: '' }) }, 'הסר');
  else if (ownedFlag) action = h('button', { class: 'btn tiny primary', onClick: () => netSend({ type: 'equip', kind, id: offer.id }) }, 'לבישה');
  else if (locked) action = h('span', { class: 'badge bad' }, '🔒 רמה ' + offer.level);
  else
    action = h(
      'button',
      {
        class: 'btn tiny accent',
        disabled: u.coins < offer.price,
        onClick: () => {
          sfx.click();
          netSend({ type: 'buy', kind, id: offer.id });
        }
      },
      '🪙 ' + offer.price
    );
  return h('div', { class: 'item-card' + (equippedFlag ? ' eq' : '') + (ownedFlag ? ' owned' : '') + (locked ? ' locked' : '') }, h('div', { class: 'pv' }, preview), h('div', { class: 'ttl' }, title), sub ? h('div', { class: 'muted small' }, sub) : null, h('div', { class: 'act' }, action));
}

function shopPanel() {
  const u = app.user;
  const shop = app.shop;
  const wrap = h('div', null);
  const me = { id: u.uid, name: u.name, emoji: u.avatar, frame: u.equipped.frame, fx: u.equipped.fx };
  wrap.appendChild(h('div', { class: 'card center' }, avatarEl(me, 'lg'), h('div', { class: 'prof-name', style: { justifyContent: 'center', marginTop: '6px' } }, nameEl(me)), u.equipped.title ? h('div', { class: 'muted' }, u.equipped.title) : null, h('div', { class: 'coin-chip big', style: { marginTop: '8px' } }, '🪙 ' + u.coins)));

  const items = h('div', { class: 'grid2' });
  const countOf = id => (id === 'xpboost' ? u.boostGames + ' משחקים' : (u.inv[id] || 0) + ' ברשותך');
  for (const it of shop.items) {
    items.appendChild(
      h(
        'div',
        { class: 'item-card' },
        h('div', { class: 'pv big' }, it.emoji),
        h('div', { class: 'ttl' }, it.name),
        h('div', { class: 'muted small' }, it.desc),
        h('div', { class: 'small', style: { fontWeight: 700 } }, countOf(it.id)),
        h(
          'div',
          { class: 'act' },
          h(
            'button',
            {
              class: 'btn tiny accent',
              disabled: u.coins < it.price,
              onClick: () => {
                sfx.click();
                netSend({ type: 'buy', kind: 'item', id: it.id });
              }
            },
            '🪙 ' + it.price
          )
        )
      )
    );
  }
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '⚡ פריטי עזר'), h('div', { class: 'muted small', style: { marginBottom: '8px' } }, 'משתמשים בהם תוך כדי משחק'), items));

  const avGrid = h('div', { class: 'grid3' });
  for (const a of app.freeAvatars) {
    avGrid.appendChild(shopItemCard('avatar', { id: a, level: 0 }, true, u.avatar === a, h('span', { class: 'big-emoji' }, a), 'חינם', ''));
  }
  for (const a of shop.avatars) {
    const owned = u.owned.avatars.includes(a.id);
    avGrid.appendChild(shopItemCard('avatar', a, owned, u.avatar === a.id, h('span', { class: 'big-emoji' }, a.id), 'אווטאר', ''));
  }
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '🙂 אווטארים'), avGrid));

  const frames = h('div', { class: 'grid3' });
  for (const f of shop.frames) {
    frames.appendChild(shopItemCard('frame', f, u.owned.frames.includes(f.id), u.equipped.frame === f.id, avatarEl({ id: u.uid, name: u.name, emoji: u.avatar, frame: f.id }, 'md'), f.name, ''));
  }
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '🖼️ מסגרות'), frames));

  const fx = h('div', { class: 'grid3' });
  for (const f of shop.fx) {
    fx.appendChild(shopItemCard('fx', f, u.owned.fx.includes(f.id), u.equipped.fx === f.id, h('span', { class: 'fx-prev ' + f.id }, u.name), f.name, ''));
  }
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '✨ אפקטים לשם'), fx));

  const titles = h('div', { class: 'grid3' });
  for (const t of shop.titles) {
    titles.appendChild(shopItemCard('title', t, u.owned.titles.includes(t.id), u.equipped.title === t.id, h('span', { class: 'title-prev' }, t.id), 'תואר', ''));
  }
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '🎖️ תארים'), titles));

  const themes = h('div', { class: 'grid3' });
  const themeBtn = h('button', { class: 'btn tiny' + (u.equipped.theme ? '' : ' primary'), onClick: () => netSend({ type: 'equip', kind: 'theme', id: '' }) }, 'ערכת צבעים רגילה');
  for (const t of shop.themes) {
    themes.appendChild(shopItemCard('theme', t, u.owned.themes.includes(t.id), u.equipped.theme === t.id, h('span', { class: 'theme-prev sk-' + t.id }), t.name, ''));
  }
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '🎨 ערכות צבעים'), themes, h('div', { style: { marginTop: '10px' } }, themeBtn)));
  return wrap;
}

function achPanel() {
  const u = app.user;
  const done = u.ach.filter(a => a.done).length;
  const grid = h('div', { class: 'grid2' });
  for (const a of u.ach) {
    grid.appendChild(h('div', { class: 'item-card ach' + (a.done ? ' owned' : ' locked') }, h('div', { class: 'pv big' }, a.done ? a.emoji : '🔒'), h('div', { class: 'ttl' }, a.name), h('div', { class: 'muted small' }, a.desc), h('div', { class: 'small', style: { fontWeight: 700 } }, a.done ? '✓ הושג' : 'פרס: 🪙 ' + a.reward)));
  }
  const s = u.stats;
  const stats = h(
    'div',
    { class: 'card' },
    h('h3', null, '📊 הסטטיסטיקה שלי'),
    h(
      'div',
      { class: 'stat-grid' },
      h('div', null, h('b', null, s.games), h('span', null, 'משחקים')),
      h('div', null, h('b', null, s.wins), h('span', null, 'ניצחונות')),
      h('div', null, h('b', null, s.unique), h('span', null, 'מילים ייחודיות')),
      h('div', null, h('b', null, s.bestRound), h('span', null, 'סיבוב שיא')),
      h('div', null, h('b', null, s.earned), h('span', null, 'מטבעות הורווחו')),
      h('div', null, h('b', null, u.daily.streak), h('span', null, 'ימי רצף'))
    )
  );
  return h('div', null, stats, h('div', { class: 'card' }, h('h3', null, '🏅 הישגים (' + done + '/' + u.ach.length + ')'), grid));
}

function boardPanel() {
  const kinds = [
    ['xp', 'ניסיון'],
    ['wins', 'ניצחונות'],
    ['coins', 'הרווחים']
  ];
  const chips = h(
    'div',
    { class: 'chips' },
    kinds.map(([k, label]) =>
      h(
        'button',
        {
          class: 'chip' + (app.boardKind === k ? ' on' : ''),
          onClick: () => {
            app.boardKind = k;
            app.board = null;
            renderHub();
          }
        },
        label
      )
    )
  );
  const list = h('div', { class: 'board' });
  if (!app.board) {
    list.appendChild(h('div', { class: 'muted center' }, 'טוענים...'));
    netSend({ type: 'leaderboard', kind: app.boardKind });
  } else if (!app.board.length) {
    list.appendChild(h('div', { class: 'muted center' }, 'עדיין אין שחקנים בטבלה. תהיו הראשונים!'));
  } else {
    app.board.forEach((r, i) => {
      list.appendChild(
        h(
          'div',
          { class: 'item' + (r.me ? ' me' : '') },
          h('div', { class: 'rank' }, i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1),
          avatarEl({ id: r.name, name: r.name, emoji: r.emoji, frame: r.frame }, 'sm'),
          h('div', { class: 'grow', style: { minWidth: 0 } }, h('div', { class: 'nm' }, nameEl(r)), h('div', { class: 'muted small' }, 'רמה ' + r.level + (r.title ? ' · ' + r.title : ''))),
          h('div', { class: 'score' }, r.value)
        )
      );
    });
  }
  return h('div', { class: 'card' }, h('h3', null, '🏆 מובילים'), chips, h('div', { style: { height: '10px' } }), list);
}

function ownerBtn(label, fn, cls) {
  return h('button', { class: 'btn tiny ' + (cls || ''), onClick: fn }, label);
}

const WORD_STATUS = { builtin: 'במילון הפנימי', added: 'נוספה ידנית', learned: 'נלמדה מהאינטרנט', blocked: 'חסומה' };

function wordChips(title, words, kind, key, filter, hint) {
  const f = filter.trim();
  const shown = (f ? words.filter(w => w.includes(f)) : words).slice(0, 150);
  const box = h('div', { class: 'word-chips' });
  for (const w of shown) {
    box.appendChild(
      h(
        'span',
        { class: 'word-chip ' + kind },
        w,
        h('button', { class: 'x', title: kind === 'block' ? 'שחרור' : 'הסרה', onClick: () => netSend({ type: 'owner', action: 'wordsRemove', key, word: w, kind }) }, kind === 'block' ? '↩' : '✕')
      )
    );
  }
  if (!words.length) box.appendChild(h('span', { class: 'muted small' }, 'אין מילים'));
  else if (!shown.length) box.appendChild(h('span', { class: 'muted small' }, 'אין התאמה לחיפוש'));
  return h('div', { class: 'word-group' }, h('div', { class: 'word-title' }, title + ' (' + words.length + ')'), hint ? h('div', { class: 'muted small' }, hint) : null, box);
}

function wordsCard(o) {
  const w = o.words;
  if (!w) {
    if (!o.wordsAsked) {
      o.wordsAsked = true;
      netSend({ type: 'owner', action: 'wordsInfo' });
    }
    return h('div', { class: 'card muted center' }, 'טוענים את מחסן המילים...');
  }
  if (!w.lists.some(l => l.key === o.wordKey)) o.wordKey = w.lists[0].key;
  if (!o.wordsList || o.wordsList.key !== o.wordKey) {
    if (o.wordsListAsked !== o.wordKey) {
      o.wordsListAsked = o.wordKey;
      netSend({ type: 'owner', action: 'wordsList', key: o.wordKey });
    }
  }
  const cur = w.lists.find(l => l.key === o.wordKey);
  const list = o.wordsList && o.wordsList.key === o.wordKey ? o.wordsList : { add: [], learned: [], block: [] };

  const sel = h('select', null, w.lists.map(l => h('option', { value: l.key, selected: l.key === o.wordKey }, l.emoji + ' ' + l.label + ' · ' + (l.builtin + l.added + l.learned) + ' מילים')));
  sel.addEventListener('change', () => {
    o.wordKey = sel.value;
    o.wordsList = null;
    o.wordsCheck = null;
    o.wordsListAsked = '';
    renderHub();
  });

  const addBox = h('textarea', { rows: '3', placeholder: 'מילים להוספה, מופרדות בפסיק או בשורה חדשה', maxlength: '4000' });
  addBox.value = o.draftAdd;
  addBox.addEventListener('input', () => (o.draftAdd = addBox.value));
  const addBtn = ownerBtn('➕ הוספה למחסן', () => netSend({ type: 'owner', action: 'wordsAdd', key: o.wordKey, text: addBox.value }), 'primary');

  const checkIn = h('input', { type: 'text', placeholder: 'לבדוק מילה (במילון ובאינטרנט)', maxlength: '40', value: o.draftCheck });
  checkIn.addEventListener('input', () => (o.draftCheck = checkIn.value));
  const doCheck = () => {
    if (!checkIn.value.trim()) return;
    o.wordsCheck = { pending: true, word: checkIn.value.trim() };
    netSend({ type: 'owner', action: 'wordsCheck', key: o.wordKey, word: checkIn.value });
    renderHub();
  };
  checkIn.addEventListener('keydown', e => {
    if (e.key === 'Enter') doCheck();
  });

  const res = h('div', { class: 'word-result' });
  const c = o.wordsCheck;
  if (c && c.pending) res.appendChild(h('div', { class: 'muted small' }, 'בודקים את "' + c.word + '"...'));
  else if (c && c.key === o.wordKey) {
    res.appendChild(h('div', null, h('b', null, c.word), ' · ' + (c.status ? WORD_STATUS[c.status] : 'לא במילון')));
    const on = c.online;
    if (!w.online) res.appendChild(h('div', { class: 'muted small' }, 'הבדיקה האונליין כבויה'));
    else if (on && on.ok === true) res.appendChild(h('div', { class: 'ok-text' }, '✓ נמצא באינטרנט: ' + on.label + (on.description ? ' — ' + on.description : '')));
    else if (on && on.ok === false) res.appendChild(h('div', { class: 'muted small' }, on.reason === 'wrong-category' ? '✗ קיים באינטרנט אבל לא מסווג בקטגוריה הזו' : '✗ לא נמצא באינטרנט'));
    else res.appendChild(h('div', { class: 'muted small' }, 'הבדיקה האונליין לא זמינה כרגע'));
    const acts = [];
    if (c.status === 'blocked') acts.push(ownerBtn('↩ שחרור חסימה', () => netSend({ type: 'owner', action: 'wordsRemove', key: o.wordKey, word: c.word, kind: 'block' })));
    else {
      if (!c.status) acts.push(ownerBtn('➕ הוספה למחסן', () => netSend({ type: 'owner', action: 'wordsAdd', key: o.wordKey, text: c.word }), 'primary'));
      acts.push(ownerBtn('🚫 חסימת המילה', () => netSend({ type: 'owner', action: 'wordsBlock', key: o.wordKey, word: c.word }), 'accent'));
    }
    res.appendChild(h('div', { class: 'row', style: { marginTop: '6px' } }, acts));
  }

  const filter = h('input', { type: 'text', placeholder: 'סינון הרשימות למטה', value: o.draftFilter });
  filter.addEventListener('input', () => {
    o.draftFilter = filter.value;
    clearTimeout(filter._t);
    filter._t = setTimeout(() => {
      o.refocusFilter = true;
      renderHub();
    }, 250);
  });
  if (o.refocusFilter) {
    o.refocusFilter = false;
    setTimeout(() => {
      filter.focus();
      filter.setSelectionRange(filter.value.length, filter.value.length);
    }, 0);
  }

  const st = w.stats || {};
  return h(
    'div',
    { class: 'card' },
    h('h3', null, '📚 מחסן מילים'),
    h('div', { class: 'muted small', style: { marginBottom: '8px' } }, 'מילה שלא ברשימה נבדקת אוטומטית באינטרנט (ויקינתונים) לפי הקטגוריה. אם נמצאה היא מתקבלת ונשמרת במחסן. מכאן אפשר להוסיף מילים, לחסום מילים ולהסיר.'),
    h(
      'div',
      { class: 'toggle-row' },
      h('div', { style: { fontWeight: 700 } }, w.envOff ? 'בדיקה אונליין: כבויה בהגדרות השרת' : w.online ? 'בדיקה אונליין: פעילה' : 'בדיקה אונליין: כבויה'),
      w.envOff ? null : h('button', { class: 'switch' + (w.online ? ' on' : ''), onClick: () => netSend({ type: 'owner', action: 'wordsOnline', on: !w.online }) })
    ),
    h('div', { class: 'muted small', style: { margin: '6px 0 10px' } }, 'נבדקו: ' + (st.checks || 0) + ' · נמצאו: ' + (st.found || 0) + ' · לא נמצאו: ' + (st.notFound || 0) + ' · שגיאות: ' + (st.errors || 0) + ' · ממטמון: ' + (st.cached || 0) + ' · מעל המכסה: ' + (st.limited || 0)),
    h('div', { class: 'row', style: { marginBottom: '10px' } }, ownerBtn('🧹 ניקוי מטמון בדיקות', () => netSend({ type: 'owner', action: 'wordsClearCache' }))),
    h('div', { class: 'field-block' }, sel),
    cur ? h('div', { class: 'muted small', style: { margin: '6px 0 10px' } }, 'מובנות: ' + cur.builtin + ' · נוספו ידנית: ' + cur.added + ' · נלמדו: ' + cur.learned + ' · חסומות: ' + cur.blocked) : null,
    addBox,
    h('div', { class: 'row', style: { margin: '6px 0 12px' } }, addBtn),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, checkIn), ownerBtn('בדיקה', doCheck, 'primary')),
    res,
    h('div', { style: { height: '10px' } }),
    filter,
    wordChips('✍️ נוספו ידנית', list.add, 'add', o.wordKey, o.draftFilter),
    wordChips('🌐 נלמדו מהאינטרנט', list.learned, 'learned', o.wordKey, o.draftFilter, 'מילים שנמצאו באינטרנט ואושרו. אם אחת שגויה אפשר להסיר או לחסום.'),
    wordChips('🚫 חסומות', list.block, 'block', o.wordKey, o.draftFilter, 'לא יתקבלו גם אם הן במילון או באינטרנט.')
  );
}

function ownerPanel() {
  const o = app.owner;
  const st = o.stats;
  const wrap = h('div', null);
  if (!st) {
    wrap.appendChild(h('div', { class: 'card muted center' }, 'טוענים נתונים...'));
    netSend({ type: 'owner', action: 'stats' });
    netSend({ type: 'owner', action: 'users', query: o.query });
    return wrap;
  }
  const fmt = ms => (ms ? new Date(ms).toLocaleString('he-IL') : '—');
  wrap.appendChild(
    h(
      'div',
      { class: 'card' },
      h('h3', null, '👑 לוח בקרה'),
      h(
        'div',
        { class: 'stat-grid' },
        h('div', null, h('b', null, st.users), h('span', null, 'משתמשים')),
        h('div', null, h('b', null, st.online), h('span', null, 'מחוברים עכשיו')),
        h('div', null, h('b', null, st.rooms), h('span', null, 'חדרים פעילים')),
        h('div', null, h('b', null, st.games), h('span', null, 'משחקים שוחקו')),
        h('div', null, h('b', null, st.coins), h('span', null, 'מטבעות במערכת')),
        h('div', null, h('b', null, st.banned), h('span', null, 'חסומים'))
      ),
      h('div', { class: 'muted small', style: { marginTop: '10px' } }, 'אחסון: ' + (st.storage === 'github' ? 'GitHub' : 'קובץ מקומי') + ' · שמירה אחרונה: ' + fmt(st.saved) + ' · גרסה ' + st.version),
      st.saveError ? h('div', { class: 'form-msg' }, 'שגיאת שמירה: ' + st.saveError) : null,
      h('div', { class: 'row', style: { marginTop: '10px' } }, ownerBtn('💾 שמירה עכשיו', () => netSend({ type: 'owner', action: 'saveNow' })), ownerBtn('🔄 רענון', () => ((app.owner.stats = null), renderHub())))
    )
  );
  const ann = h('input', { type: 'text', maxlength: '200', placeholder: 'הודעה שתוצג לכל השחקנים', value: st.announcement });
  wrap.appendChild(
    h(
      'div',
      { class: 'card' },
      h('h3', null, '📣 הודעה לכולם'),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, ann), ownerBtn('שליחה', () => netSend({ type: 'owner', action: 'announce', text: ann.value }), 'primary'), ownerBtn('ניקוי', () => netSend({ type: 'owner', action: 'announce', text: '' })))
    )
  );
  wrap.appendChild(
    h(
      'div',
      { class: 'card' },
      h('h3', null, '🛠️ מסך "מעדכנים את האתר"'),
      h('div', { class: 'muted small', style: { marginBottom: '8px' } }, 'כשהמצב פעיל כל השחקנים (חוץ ממך) רואים מסך עדכון וחסומים מהמשחק. אחרי דיפלוי הוא מופיע אוטומטית.'),
      h('div', { class: 'toggle-row' }, h('div', { style: { fontWeight: 700 } }, st.maintenance ? 'פעיל כרגע' : 'כבוי'), h('button', { class: 'switch' + (st.maintenance ? ' on' : ''), onClick: () => netSend({ type: 'owner', action: 'maintenance', on: !st.maintenance }) }))
    )
  );
  wrap.appendChild(wordsCard(o));
  const rooms = h('div', { class: 'owner-list' });
  if (!o.rooms.length) rooms.appendChild(h('div', { class: 'muted' }, 'אין חדרים פעילים'));
  for (const r of o.rooms) {
    rooms.appendChild(h('div', { class: 'owner-row' }, h('div', { class: 'grow' }, h('b', { class: 'ltr' }, r.code), ' · ' + (r.isPublic ? 'ציבורי' : 'פרטי') + ' · ' + r.players + ' שחקנים' + (r.bots ? ' + ' + r.bots + ' בוטים' : '') + ' · ' + r.phase), ownerBtn('סגירה', () => netSend({ type: 'owner', action: 'closeRoom', code: r.code }), 'accent')));
  }
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '🏠 חדרים'), rooms));

  const q = h('input', { type: 'text', placeholder: 'חיפוש לפי שם או אימייל', value: o.query });
  const search = () => {
    o.query = q.value;
    netSend({ type: 'owner', action: 'users', query: q.value });
  };
  q.addEventListener('keydown', e => {
    if (e.key === 'Enter') search();
  });
  const users = h('div', { class: 'owner-list' });
  for (const u of o.users) {
    users.appendChild(
      h(
        'div',
        { class: 'owner-row user' + (u.banned ? ' banned' : '') },
        h('div', { class: 'grow', style: { minWidth: 0 } }, h('div', null, h('b', null, u.name), u.online ? ' 🟢' : '', u.banned ? ' 🚫' : ''), h('div', { class: 'muted small ltr', style: { textAlign: 'right' } }, u.email), h('div', { class: 'muted small' }, 'רמה ' + u.level + ' · 🪙 ' + u.coins + ' · ' + u.games + ' משחקים · ' + u.wins + ' נצחונות')),
        h(
          'div',
          { class: 'row', style: { gap: '6px' } },
          ownerBtn('🪙', () => coinsModal(u)),
          ownerBtn('🔑', () => passModal(u)),
          ownerBtn(u.banned ? 'שחרור' : '🚫', () => netSend({ type: 'owner', action: u.banned ? 'unban' : 'ban', email: u.email, query: o.query })),
          u.email === OWNER_EMAIL ? null : ownerBtn('🗑️', () => deleteModal(u))
        )
      )
    );
  }
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '👥 משתמשים'), h('div', { class: 'row' }, h('div', { class: 'grow' }, q), ownerBtn('חיפוש', search, 'primary')), h('div', { style: { height: '10px' } }), users));
  return wrap;
}

function coinsModal(u) {
  const amount = h('input', { type: 'number', placeholder: 'סכום (שלילי להורדה)', value: '100', dir: 'ltr' });
  modal('מטבעות ל-' + u.name, amount, close => [
    h('button', { class: 'btn', onClick: close }, 'ביטול'),
    h(
      'button',
      {
        class: 'btn primary',
        onClick: () => {
          netSend({ type: 'owner', action: 'give', email: u.email, amount: Number(amount.value), query: app.owner.query });
          close();
        }
      },
      'עדכון'
    )
  ]);
}

function passModal(u) {
  const pw = h('input', { type: 'text', placeholder: 'סיסמה חדשה (6 תווים לפחות)', dir: 'ltr' });
  modal('איפוס סיסמה ל-' + u.name, pw, close => [
    h('button', { class: 'btn', onClick: close }, 'ביטול'),
    h(
      'button',
      {
        class: 'btn primary',
        onClick: () => {
          netSend({ type: 'owner', action: 'resetPw', email: u.email, password: pw.value, query: app.owner.query });
          close();
        }
      },
      'איפוס'
    )
  ]);
}

function deleteModal(u) {
  modal('למחוק את ' + u.name + '?', h('p', null, 'החשבון וכל ההתקדמות יימחקו לצמיתות.'), close => [
    h('button', { class: 'btn', onClick: close }, 'ביטול'),
    h(
      'button',
      {
        class: 'btn accent',
        onClick: () => {
          netSend({ type: 'owner', action: 'delete', email: u.email, query: app.owner.query });
          close();
        }
      },
      'מחיקה'
    )
  ]);
}

export function renderHub(prefillCode) {
  if (prefillCode !== undefined && typeof prefillCode === 'string') app.prefill = prefillCode;
  stopOwnerPoll();
  app.screen = 'hub';
  app.view = null;
  app.viewKey = null;
  const u = app.user;
  if (!u) return renderLoading();
  const y = window.scrollY;
  clear(root);
  const tabs = TABS.slice();
  if (u.isOwner) tabs.push(['owner', '👑', 'Owner']);
  if (!tabs.some(t => t[0] === app.tab)) app.tab = 'play';
  const bar = h(
    'div',
    { class: 'tabs scroll' },
    tabs.map(([id, ic, label]) =>
      h(
        'button',
        {
          class: 'tab' + (app.tab === id ? ' on' : ''),
          onClick: () => {
            sfx.click();
            app.tab = id;
            if (id === 'board') app.board = null;
            if (id === 'owner') app.owner.stats = null;
            renderHub();
            window.scrollTo(0, 0);
          }
        },
        ic + ' ' + label
      )
    )
  );
  let panel;
  if (app.tab === 'quests') panel = questsPanel();
  else if (app.tab === 'shop') panel = shopPanel();
  else if (app.tab === 'ach') panel = achPanel();
  else if (app.tab === 'board') panel = boardPanel();
  else if (app.tab === 'owner') {
    panel = ownerPanel();
    ownerTimer = setInterval(() => {
      if (app.screen === 'hub' && app.tab === 'owner') {
        netSend({ type: 'owner', action: 'stats' });
      }
    }, 15000);
  } else panel = playPanel();
  const done = u.quests.filter(q => q.progress >= q.goal && !q.claimed).length;
  if (done && app.tab !== 'quests') bar.querySelectorAll('.tab')[1].appendChild(h('span', { class: 'dot' }, done));
  root.appendChild(h('div', null, app.topbar(''), profileCard(), bar, panel));
  window.scrollTo(0, y);
}

export function refreshHub() {
  if (app.screen !== 'hub') return;
  const ae = document.activeElement;
  if (ae && ae.tagName === 'INPUT' && root.contains(ae)) return;
  if (document.querySelector('.modal-back')) return;
  renderHub();
}

export function handleHubMessages(conn) {
  conn.on('daily', m => {
    if (m.ok) {
      sfx.score();
      confetti('small');
      toast('🎁 קיבלת ' + m.coins + ' מטבעות! רצף: ' + m.streak);
      for (const a of m.ach || []) toast(a.emoji + ' הישג חדש: ' + a.name + ' (+' + a.reward + ')');
    } else toast(m.text || 'לא ניתן לקחת עכשיו', 'warn');
  });
  conn.on('questClaim', m => {
    if (m.ok) {
      sfx.score();
      toast('🪙 +' + m.coins + ' מטבעות על המשימה!');
    } else toast(m.text, 'warn');
  });
  conn.on('bought', m => {
    if (m.ok) {
      sfx.win();
      toast('✅ ' + m.text);
    } else toast(m.text, 'warn');
  });
  conn.on('leaderboard', m => {
    if (m.kind !== app.boardKind) return;
    app.board = m.rows;
    if (app.screen === 'hub' && app.tab === 'board') renderHub();
  });
  conn.on('owner', m => {
    if (m.stats) app.owner.stats = m.stats;
    if (m.rooms) app.owner.rooms = m.rooms;
    if (m.users) app.owner.users = m.users;
    if (m.words) app.owner.words = m.words;
    if (m.wordsList) app.owner.wordsList = m.wordsList;
    if (m.wordsCheck) app.owner.wordsCheck = m.wordsCheck;
    if (m.action === 'wordsAdd' && m.ok) app.owner.draftAdd = '';
    if (m.text) toast(m.text, m.ok === false ? 'warn' : undefined);
    if (app.screen === 'hub' && app.tab === 'owner') {
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && root.contains(ae) && !m.wordsCheck && m.action !== 'wordsAdd') return;
      renderHub();
    }
  });
}
