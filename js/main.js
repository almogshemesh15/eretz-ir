import { HostSession, ClientSession, newCode, normalizeCode, newToken } from './net.js';
import { CATEGORIES, firstLetter, clean, fold } from './words.js';
import { categoryEmoji, SCORE, MAX_PLAYERS, MAX_CATEGORIES } from './game.js';
import { h, clear, store, sfx, isSoundOn, setSound, confetti, toast, floatEmoji, hueOf, fmtTime, copyText, modal, vibrate } from './util.js';

const EMOJIS = ['😎', '🦄', '🐯', '🦊', '🐼', '🐸', '🐵', '🦁', '🐧', '🐙', '🦉', '🐲', '👻', '🤖', '👽', '🎃', '🍕', '🍉', '🌈', '⚡', '🚀', '🎸', '⚽', '👑'];
const REACTIONS = ['😂', '🔥', '👏', '🤔', '😱', '❤️', '🙄', '🤮'];
const root = document.getElementById('app');

const app = {
  session: null,
  state: null,
  me: null,
  chat: [],
  unread: 0,
  chatOpen: false,
  profile: store.get('eretz-profile', null) || { name: '', emoji: EMOJIS[Math.floor(Math.random() * EMOJIS.length)] },
  answers: {},
  endLocal: null,
  viewKey: null,
  view: null,
  lastSec: null,
  lostAt: 0,
  wake: null,
  sendTimer: null,
  persistTimer: null,
  inputs: {},
  busy: false
};

function applyTheme() {
  const t = store.get('eretz-theme', null);
  const dark = t ? t === 'dark' : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme');
  store.set('eretz-theme', cur === 'dark' ? 'light' : 'dark');
  applyTheme();
  if (app.state) route(true);
  else renderHome();
}

function getToken() {
  let t = store.sget('eretz-token', null);
  if (!t) {
    t = newToken();
    store.sset('eretz-token', t);
  }
  return t;
}

function stats() {
  return store.get('eretz-stats', { games: 0, wins: 0 });
}

function avatar(p, cls) {
  return h('div', { class: 'avatar ' + (cls || ''), style: { '--h': hueOf(p.id) } }, p.emoji);
}

function playerOf(id) {
  return app.state ? app.state.players.find(p => p.id === id) : null;
}

function isHost() {
  return !!app.state && app.state.hostId === app.session.selfId;
}

function showRules() {
  modal(
    'איך משחקים?',
    h(
      'div',
      null,
      h('p', null, 'בכל סיבוב יוצאת אות אקראית. צריך למלא לכל קטגוריה (ארץ, עיר, חי, צומח, דומם ועוד) מילה שמתחילה באות הזאת, מהר ככל האפשר.'),
      h(
        'ol',
        null,
        h('li', null, 'כשסיימתם למלא הכול לוחצים "סיימתי!". לשאר השחקנים נשארות עוד כמה שניות לסיים.'),
        h('li', null, 'אחרי הסיבוב כולם רואים את כל התשובות. אפשר ללחוץ 👎 על תשובה שנראית לכם לא נכונה. אם רוב השחקנים מסכימים, התשובה נפסלת.'),
        h('li', null, 'תשובות שנמצאות במילון של המשחק מסומנות ב-✓ וקשה לפסול אותן (צריך שכל השחקנים יסכימו).')
      ),
      h('h3', { style: { margin: '12px 0 6px' } }, 'ניקוד'),
      h(
        'ul',
        null,
        h('li', null, SCORE.solo + ' נקודות: התשובה היחידה בקטגוריה (אם הבונוס פעיל)'),
        h('li', null, SCORE.unique + ' נקודות: תשובה תקינה שאף אחד אחר לא כתב'),
        h('li', null, SCORE.shared + ' נקודות: תשובה תקינה שגם שחקן אחר כתב'),
        h('li', null, '0 נקודות: ריק, לא מתחיל באות או נפסל'),
        h('li', null, '+' + SCORE.stop + ' בונוס למי שעצר את הסיבוב וכל התשובות שלו תקינות')
      ),
      h('p', { class: 'muted small' }, 'המשחק רץ ישירות בין הטלפונים והמחשבים של השחקנים. המארח צריך להשאיר את הדף פתוח לאורך המשחק.')
    )
  );
}

function topbar(title, inRoom) {
  const bar = h('div', { class: 'topbar' });
  if (inRoom) bar.appendChild(h('button', { class: 'icon-btn', title: 'יציאה', onClick: confirmLeave }, '🚪'));
  bar.appendChild(h('div', { class: 'title' }, title || ''));
  bar.appendChild(h('button', { class: 'icon-btn', title: 'חוקים', onClick: showRules }, '❓'));
  bar.appendChild(
    h(
      'button',
      {
        class: 'icon-btn',
        title: 'צליל',
        onClick: e => {
          setSound(!isSoundOn());
          e.currentTarget.textContent = isSoundOn() ? '🔊' : '🔇';
          sfx.click();
        }
      },
      isSoundOn() ? '🔊' : '🔇'
    )
  );
  bar.appendChild(h('button', { class: 'icon-btn', title: 'מצב כהה', onClick: toggleTheme }, document.documentElement.getAttribute('data-theme') === 'dark' ? '☀️' : '🌙'));
  return bar;
}

function confirmLeave() {
  if (!app.session) return;
  modal('לצאת מהחדר?', h('p', null, isHost() ? 'אתם המארחים. יציאה תסגור את החדר לכל השחקנים.' : 'אפשר תמיד להצטרף שוב עם הקוד.'), close => [
    h('button', { class: 'btn', onClick: close }, 'להישאר'),
    h(
      'button',
      {
        class: 'btn accent',
        onClick: () => {
          close();
          leaveRoom('');
        }
      },
      'יציאה'
    )
  ]);
}

function leaveRoom(message) {
  const s = app.session;
  app.session = null;
  app.state = null;
  app.me = null;
  app.viewKey = null;
  app.view = null;
  app.chat = [];
  app.unread = 0;
  app.chatOpen = false;
  app.endLocal = null;
  store.del('eretz-host');
  store.sdel('eretz-client');
  if (s) s.close();
  releaseWake();
  document.getElementById('conn-banner').hidden = true;
  document.getElementById('chat-dock').textContent = '';
  history.replaceState(null, '', location.pathname);
  renderHome();
  if (message) toast(message, 'warn');
}

async function requestWake() {
  try {
    if ('wakeLock' in navigator && !app.wake) {
      app.wake = await navigator.wakeLock.request('screen');
      app.wake.addEventListener('release', () => {
        app.wake = null;
      });
    }
  } catch (e) {
    app.wake = null;
  }
}

function releaseWake() {
  try {
    if (app.wake) app.wake.release();
  } catch (e) {
    return;
  }
  app.wake = null;
}

function saveProfile(name, emoji) {
  app.profile = { name: String(name || '').trim().slice(0, 14), emoji };
  store.set('eretz-profile', app.profile);
}

function errorText(err) {
  const t = err && err.type;
  if (t === 'peer-unavailable') return 'החדר לא נמצא. בדקו את הקוד, או שהמארח כבר סגר את החדר.';
  if (t === 'full') return 'החדר מלא.';
  if (t === 'unavailable-id') return 'הקוד כבר תפוס, נסו שוב.';
  if (t === 'timeout') return 'ההתחברות ארכה יותר מדי. בדקו חיבור לאינטרנט ונסו שוב.';
  if (t === 'network' || t === 'socket-error' || t === 'socket-closed' || t === 'server-error') return 'אין חיבור לשרת ההתחברות. בדקו את האינטרנט ונסו שוב.';
  if (t === 'browser-incompatible') return 'הדפדפן לא תומך. נסו Chrome או Safari עדכניים.';
  return 'משהו השתבש בהתחברות. נסו שוב.';
}

function setBusy(text) {
  clear(root);
  root.appendChild(h('div', { class: 'big-center' }, h('div', { class: 'letter-big spin' }, '?'), h('h2', null, text)));
}

function attach(session) {
  app.session = session;
  session.on('message', handleMsg);
  session.on('lost', () => {
    app.lostAt = Date.now();
    document.getElementById('conn-banner').hidden = false;
  });
  session.on('connected', msg => {
    document.getElementById('conn-banner').hidden = true;
    if (msg && Array.isArray(msg.chat) && !app.chat.length) app.chat = msg.chat.slice(-60);
  });
  session.on('hostGone', () => leaveRoom('החיבור למארח נותק'));
  session.on('neterror', err => {
    if (err && (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')) toast('בעיית רשת, מנסים להתאושש...', 'warn');
  });
}

async function createRoom(resume) {
  const name = app.profile.name;
  if (!name) return toast('איך קוראים לך?', 'warn');
  if (app.busy) return;
  app.busy = true;
  setBusy(resume ? 'חוזרים לחדר...' : 'יוצרים חדר...');
  const token = resume ? resume.token : getToken();
  let code = resume ? resume.code : newCode();
  let lastErr = null;
  for (let i = 0; i < 4; i++) {
    const s = new HostSession(code, app.profile, token, resume ? resume.data : null);
    attach(s);
    try {
      await s.open(resume ? 14 : 1);
      store.sset('eretz-token', token);
      app.busy = false;
      requestWake();
      persistHost();
      return;
    } catch (err) {
      lastErr = err;
      app.session = null;
      if (!resume && err && err.type === 'unavailable-id') {
        code = newCode();
        continue;
      }
      break;
    }
  }
  app.busy = false;
  renderHome();
  toast(errorText(lastErr), 'warn');
}

async function joinRoom(rawCode, silent) {
  const code = normalizeCode(rawCode);
  if (code.length !== 5) return toast('הקוד הוא 5 תווים', 'warn');
  if (!app.profile.name) return toast('איך קוראים לך?', 'warn');
  if (app.busy) return;
  app.busy = true;
  setBusy('מתחברים לחדר ' + code + '...');
  const token = getToken();
  const s = new ClientSession(code, app.profile, token);
  attach(s);
  try {
    await s.open();
    store.sset('eretz-client', { code });
    app.busy = false;
    requestWake();
  } catch (err) {
    app.busy = false;
    app.session = null;
    try {
      s.close();
    } catch (e) {
      app.session = null;
    }
    store.sdel('eretz-client');
    renderHome(code);
    toast(errorText(err), 'warn');
  }
}

function persistHost() {
  if (!app.session || !app.session.isHost || !app.session.game) return;
  if (app.persistTimer) return;
  app.persistTimer = setTimeout(() => {
    app.persistTimer = null;
    if (!app.session || !app.session.isHost || !app.session.game) return;
    store.set('eretz-host', { code: app.session.code, token: app.session.selfId, ts: Date.now(), data: app.session.game.serialize() });
  }, 400);
}

function handleMsg(msg) {
  if (!msg) return;
  switch (msg.type) {
    case 'state':
      onState(msg.state);
      break;
    case 'chat':
      app.chat.push(msg.entry);
      if (app.chat.length > 80) app.chat.shift();
      if (msg.entry.from !== app.session.selfId) {
        if (!app.chatOpen) {
          app.unread += 1;
          sfx.chat();
        }
      }
      renderChat();
      break;
    case 'react': {
      const p = playerOf(msg.from);
      floatEmoji(msg.emoji, p ? p.name : '');
      break;
    }
    case 'toast':
      toast(msg.text);
      break;
    case 'stopped': {
      const p = playerOf(msg.pid);
      sfx.stop();
      vibrate(200);
      if (p && msg.pid !== app.session.selfId) toast('✋ ' + p.name + ' סיים/ה!', 'warn');
      break;
    }
    case 'kicked':
      leaveRoom('הוצאת מהחדר');
      break;
    case 'hostLeft':
      leaveRoom('המארח סגר את החדר');
      break;
  }
}

function onState(state) {
  const prev = app.state;
  app.state = state;
  app.endLocal = state.remaining === null ? null : Date.now() + state.remaining;
  app.me = state.players.find(p => p.id === app.session.selfId) || null;
  if (!app.me) {
    leaveRoom('את/ה לא בחדר יותר');
    return;
  }
  if (app.session.isHost) persistHost();
  const key = state.phase + ':' + (state.phase === 'lobby' ? 0 : state.round);
  if (key !== app.viewKey) {
    onPhaseChange(prev, state);
    app.viewKey = key;
    route(true);
  } else {
    route(false);
  }
  if (!document.querySelector('.chat-fab')) renderChat();
}

function restoreAnswers(state) {
  let restored = {};
  const saved = store.sget('eretz-answers', null);
  if (saved && saved.code === state.code && saved.round === state.round && saved.answers) restored = saved.answers;
  if (app.session.isHost && app.session.game && app.session.game.answers[app.session.selfId]) {
    const fromGame = app.session.game.answers[app.session.selfId];
    for (const c of Object.keys(fromGame)) if (fromGame[c] && !restored[c]) restored[c] = fromGame[c];
  }
  return restored;
}

function onPhaseChange(prev, state) {
  const before = prev ? prev.phase : null;
  if (!prev && (state.phase === 'playing' || state.phase === 'collecting')) {
    app.answers = restoreAnswers(state);
    if (state.phase === 'collecting') flushAnswers();
    return;
  }
  if (state.phase === 'countdown') {
    app.answers = {};
    sfx.join();
  } else if (state.phase === 'playing') {
    app.answers = {};
    sfx.go();
    vibrate(120);
  } else if (state.phase === 'collecting') {
    flushAnswers();
    sfx.end();
  } else if (state.phase === 'results') {
    sfx.score();
  } else if (state.phase === 'final' && before !== 'final') {
    sfx.win();
    confetti('big');
    const st = stats();
    st.games += 1;
    const top = Math.max(...state.players.map(p => p.score));
    if (app.me && app.me.score === top && top > 0) st.wins += 1;
    store.set('eretz-stats', st);
  } else if (state.phase === 'lobby' && before && before !== 'lobby') {
    app.answers = {};
  }
}

function route(fresh) {
  const st = app.state;
  if (!st) return;
  if (!fresh && app.view && app.view.update) {
    app.view.update();
    return;
  }
  const y = window.scrollY;
  clear(root);
  let view;
  if (st.phase === 'lobby') view = viewLobby();
  else if (st.phase === 'countdown') view = viewCountdown();
  else if (st.phase === 'playing' || st.phase === 'collecting') view = viewPlaying();
  else if (st.phase === 'review') view = viewReview();
  else if (st.phase === 'results') view = viewResults();
  else view = viewFinal();
  app.view = view;
  root.appendChild(view.el);
  if (view.after) view.after();
  const same = app.lastRouteKey === app.viewKey;
  app.lastRouteKey = app.viewKey;
  window.scrollTo(0, same ? y : 0);
}

function renderHome(prefillCode) {
  app.view = null;
  app.viewKey = null;
  clear(root);
  const params = new URLSearchParams(location.search);
  const urlCode = prefillCode || normalizeCode(params.get('room') || '');
  const nameInput = h('input', {
    type: 'text',
    maxlength: '14',
    placeholder: 'השם שלך',
    value: app.profile.name,
    autocomplete: 'off',
    onInput: e => saveProfile(e.target.value, app.profile.emoji)
  });
  const grid = h('div', { class: 'emoji-grid' });
  const drawEmojis = () => {
    clear(grid);
    for (const e of EMOJIS) {
      grid.appendChild(
        h(
          'button',
          {
            class: 'emoji-opt' + (e === app.profile.emoji ? ' sel' : ''),
            onClick: () => {
              saveProfile(nameInput.value, e);
              sfx.click();
              drawEmojis();
            }
          },
          e
        )
      );
    }
  };
  drawEmojis();
  const codeInput = h('input', {
    type: 'text',
    class: 'code-input ltr',
    maxlength: '5',
    placeholder: 'קוד חדר',
    value: urlCode,
    autocomplete: 'off',
    autocapitalize: 'characters',
    onInput: e => {
      e.target.value = normalizeCode(e.target.value);
    },
    onKeydown: e => {
      if (e.key === 'Enter') doJoin();
    }
  });
  const doJoin = () => {
    saveProfile(nameInput.value, app.profile.emoji);
    joinRoom(codeInput.value);
  };
  const saved = store.get('eretz-host', null);
  const resumable = saved && Date.now() - saved.ts < 6 * 3600 * 1000 && saved.data && saved.data.phase !== 'final';
  const st = stats();
  root.appendChild(
    h(
      'div',
      null,
      topbar('', false),
      h('div', { class: 'hero' }, h('span', { class: 'globe' }, '🌍'), h('div', { class: 'logo' }, h('span', null, 'ארץ'), h('span', null, 'עיר')), h('p', { class: 'muted' }, 'המשחק הקלאסי, אונליין עם החברים. בלי הרשמה, בלי התקנה.')),
      resumable
        ? h(
            'div',
            { class: 'card' },
            h('h3', null, '🔁 יש לך חדר פתוח'),
            h('p', { class: 'muted' }, 'חדר ' + saved.code + ' עדיין שמור מהפעם הקודמת. אפשר להמשיך בדיוק מאיפה שעצרתם.'),
            h(
              'div',
              { class: 'row' },
              h(
                'button',
                {
                  class: 'btn primary grow',
                  onClick: () => {
                    saveProfile(nameInput.value || app.profile.name, app.profile.emoji);
                    createRoom(saved);
                  }
                },
                'המשך בחדר ' + saved.code
              ),
              h(
                'button',
                {
                  class: 'btn',
                  onClick: () => {
                    store.del('eretz-host');
                    renderHome();
                  }
                },
                'מחק'
              )
            )
          )
        : null,
      h('div', { class: 'card' }, h('h3', null, '🙂 מי אתם?'), nameInput, h('div', { style: { height: '12px' } }), grid),
      h(
        'div',
        { class: 'card' },
        h('h3', null, '🎮 להתחיל לשחק'),
        h(
          'button',
          {
            class: 'btn primary big block',
            onClick: () => {
              saveProfile(nameInput.value, app.profile.emoji);
              createRoom(null);
            }
          },
          'יצירת חדר חדש'
        ),
        h('div', { class: 'center muted', style: { margin: '14px 0' } }, 'או הצטרפו לחדר של חבר'),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, codeInput), h('button', { class: 'btn accent big', onClick: doJoin }, 'הצטרפות'))
      ),
      h('div', { class: 'center muted small' }, st.games ? 'שיחקת ' + st.games + ' משחקים · ניצחת ב-' + st.wins : 'אפשר לשחק מהטלפון, מהטאבלט או מהמחשב'),
      h('div', { class: 'center', style: { marginTop: '14px' } }, h('button', { class: 'btn ghost', onClick: showRules }, 'איך משחקים?'))
    )
  );
  if (urlCode && !app.profile.name) nameInput.focus();
}

function copyLink() {
  const url = location.origin + location.pathname + '?room=' + app.state.code;
  copyText(url).then(ok => toast(ok ? 'הקישור הועתק, שלחו לחברים!' : url));
}

function shareLink() {
  const url = location.origin + location.pathname + '?room=' + app.state.code;
  if (navigator.share) {
    navigator.share({ title: 'ארץ עיר', text: 'בואו לשחק ארץ עיר! קוד החדר: ' + app.state.code, url }).catch(() => {});
  } else copyLink();
}

function editProfile() {
  const input = h('input', { type: 'text', maxlength: '14', value: app.me.name });
  let emoji = app.me.emoji;
  const grid = h('div', { class: 'emoji-grid' });
  const draw = () => {
    clear(grid);
    for (const e of EMOJIS)
      grid.appendChild(
        h(
          'button',
          {
            class: 'emoji-opt' + (e === emoji ? ' sel' : ''),
            onClick: () => {
              emoji = e;
              draw();
            }
          },
          e
        )
      );
  };
  draw();
  modal('הפרופיל שלי', h('div', null, input, h('div', { style: { height: '12px' } }), grid), close => [
    h('button', { class: 'btn', onClick: close }, 'ביטול'),
    h(
      'button',
      {
        class: 'btn primary',
        onClick: () => {
          saveProfile(input.value || app.me.name, emoji);
          app.session.send({ type: 'profile', name: app.profile.name, emoji });
          close();
        }
      },
      'שמירה'
    )
  ]);
}

function sendSettings(patch) {
  app.session.send({ type: 'settings', settings: Object.assign({}, app.state.settings, patch) });
}

function chipGroup(options, current, editable, fmt, onPick) {
  return h(
    'div',
    { class: 'chips' },
    options.map(o =>
      h(
        'button',
        {
          class: 'chip' + (o === current ? ' on' : ''),
          disabled: !editable,
          onClick: () => {
            sfx.click();
            onPick(o);
          }
        },
        fmt(o)
      )
    )
  );
}

function toggleRow(label, desc, value, editable, onChange) {
  return h(
    'div',
    { class: 'toggle-row' },
    h('div', null, h('div', { style: { fontWeight: 700 } }, label), h('div', { class: 'muted small' }, desc)),
    h('button', {
      class: 'switch' + (value ? ' on' : ''),
      disabled: !editable,
      'aria-pressed': value ? 'true' : 'false',
      onClick: () => {
        sfx.click();
        onChange(!value);
      }
    })
  );
}

function settingsCard(editable) {
  const s = app.state.settings;
  const card = h('div', { class: 'card', id: 'settings-card' }, h('h3', null, '⚙️ הגדרות משחק', editable ? null : h('span', { class: 'muted small' }, '(המארח קובע)')));
  card.appendChild(h('div', { class: 'setting' }, h('label', { class: 'lbl' }, 'מספר סיבובים'), chipGroup([1, 3, 5, 8, 10, 15], s.rounds, editable, x => x, v => sendSettings({ rounds: v }))));
  card.appendChild(h('div', { class: 'setting' }, h('label', { class: 'lbl' }, 'זמן לסיבוב'), chipGroup([45, 60, 90, 120, 180, 0], s.roundTime, editable, x => (x === 0 ? 'עד שמישהו עוצר' : x <= 90 ? x + ' שנ׳' : x / 60 + ' דק׳'), v => sendSettings({ roundTime: v }))));
  const all = CATEGORIES.map(c => c.id).concat(s.customCategories);
  const catBox = h('div', { class: 'chips' });
  for (const name of all) {
    const on = s.categories.includes(name);
    const isCustom = s.customCategories.includes(name);
    catBox.appendChild(
      h(
        'button',
        {
          class: 'chip' + (on ? ' on' : ''),
          disabled: !editable,
          onClick: () => {
            sfx.click();
            let next = s.categories.slice();
            if (on) {
              if (next.length > 1) next = next.filter(x => x !== name);
            } else if (next.length < MAX_CATEGORIES) next.push(name);
            sendSettings({ categories: next });
          }
        },
        categoryEmoji(name) + ' ' + name,
        isCustom && editable
          ? h(
              'span',
              {
                style: { marginInlineStart: '8px', opacity: '0.8' },
                onClick: e => {
                  e.stopPropagation();
                  sendSettings({ customCategories: s.customCategories.filter(x => x !== name), categories: s.categories.filter(x => x !== name) });
                }
              },
              '✕'
            )
          : null
      )
    );
  }
  const catSetting = h('div', { class: 'setting' }, h('label', { class: 'lbl' }, 'קטגוריות (' + s.categories.length + ' נבחרו, עד ' + MAX_CATEGORIES + ')'), catBox);
  if (editable) {
    const inp = h('input', { type: 'text', maxlength: '24', placeholder: 'קטגוריה משלכם, למשל: שחקן כדורגל', autocomplete: 'off' });
    const add = () => {
      const v = inp.value.replace(/\s+/g, ' ').trim();
      if (!v) return;
      if (s.customCategories.length >= 8) return toast('אפשר עד 8 קטגוריות מותאמות', 'warn');
      if (all.includes(v)) return toast('הקטגוריה כבר קיימת', 'warn');
      const cats = s.categories.length < MAX_CATEGORIES ? s.categories.concat([v]) : s.categories;
      sendSettings({ customCategories: s.customCategories.concat([v]), categories: cats });
      inp.value = '';
    };
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') add();
    });
    catSetting.appendChild(h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'grow' }, inp), h('button', { class: 'btn', onClick: add }, 'הוספה')));
  }
  card.appendChild(catSetting);
  card.appendChild(toggleRow('אותיות קשות', 'כולל ו׳, ז׳, ט׳, ע׳, צ׳, ג׳ בהגרלה', s.hardLetters, editable, v => sendSettings({ hardLetters: v })));
  card.appendChild(toggleRow('בונוס תשובה יחידה', SCORE.solo + ' נקודות כשרק שחקן אחד ענה נכון בקטגוריה', s.soloBonus, editable, v => sendSettings({ soloBonus: v })));
  card.appendChild(toggleRow('בונוס עצירה', '+' + SCORE.stop + ' למי שעוצר עם כל התשובות תקינות', s.stopBonus, editable, v => sendSettings({ stopBonus: v })));
  card.appendChild(h('div', { class: 'setting', style: { marginTop: '14px' } }, h('label', { class: 'lbl' }, 'שניות אחרי שמישהו עוצר'), chipGroup([5, 10, 15, 20], s.stopGrace, editable, x => x, v => sendSettings({ stopGrace: v }))));
  card.appendChild(h('div', { class: 'setting' }, h('label', { class: 'lbl' }, 'זמן לבדיקת תשובות'), chipGroup([20, 30, 45, 60, 90], s.reviewTime, editable, x => x + ' שנ׳', v => sendSettings({ reviewTime: v }))));
  return card;
}

function playersCard(withKick) {
  const st = app.state;
  const box = h('div', { class: 'players' });
  for (const p of st.players) {
    box.appendChild(
      h(
        'div',
        { class: 'pl' + (p.id === app.session.selfId ? ' me' : '') + (p.connected ? '' : ' off') },
        avatar(p),
        h('div', { style: { minWidth: 0 } }, h('div', { class: 'nm' }, p.name), h('div', { class: 'sub' }, p.isHost ? '👑 מארח' : p.connected ? 'מחובר' : 'מנותק')),
        withKick && p.id !== app.session.selfId ? h('button', { class: 'kick', title: 'הוצא מהחדר', onClick: () => app.session.send({ type: 'kick', target: p.id }) }, '✕') : null
      )
    );
  }
  return h(
    'div',
    { class: 'card' },
    h('h3', null, '👥 שחקנים (' + st.players.length + '/' + MAX_PLAYERS + ')', h('button', { class: 'btn tiny', style: { marginInlineStart: 'auto' }, onClick: editProfile }, '✏️ הפרופיל שלי')),
    box
  );
}

function viewLobby() {
  const st = app.state;
  const host = isHost();
  const el = h('div', null, topbar('לובי', true));
  el.appendChild(
    h(
      'div',
      { class: 'card center' },
      h('div', { class: 'muted' }, 'קוד החדר'),
      h('div', { class: 'room-code ltr' }, st.code),
      h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '10px' } }, h('button', { class: 'btn primary', onClick: shareLink }, '📤 שליחת הזמנה'), h('button', { class: 'btn', onClick: copyLink }, '🔗 העתקת קישור'), h('button', { class: 'btn', onClick: () => copyText(st.code).then(() => toast('הקוד הועתק')) }, 'העתקת קוד'))
    )
  );
  const players = h('div', { id: 'lobby-players' }, playersCard(host));
  const settings = h('div', { id: 'lobby-settings' }, settingsCard(host));
  el.appendChild(players);
  el.appendChild(settings);
  const actions = h('div', { class: 'sticky-actions' }, h('div', { class: 'inner', id: 'lobby-actions' }));
  el.appendChild(actions);
  const fill = () => {
    const box = actions.querySelector('#lobby-actions');
    clear(box);
    if (host) {
      const n = app.state.players.filter(p => p.connected).length;
      box.appendChild(
        h(
          'button',
          {
            class: 'btn primary big grow',
            onClick: () => {
              sfx.click();
              app.session.send({ type: 'start' });
            }
          },
          n < 2 ? '🚀 התחלה (כיף יותר עם חברים)' : '🚀 התחילו משחק! (' + n + ' שחקנים)'
        )
      );
    } else {
      box.appendChild(h('div', { class: 'waiting grow', style: { margin: 0 } }, '⏳ ממתינים שהמארח יתחיל את המשחק...'));
    }
  };
  fill();
  return {
    el,
    update() {
      const sc = window.scrollY;
      const pl = el.querySelector('#lobby-players');
      clear(pl);
      pl.appendChild(playersCard(isHost()));
      const se = el.querySelector('#lobby-settings');
      const focused = document.activeElement && se.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
      const val = focused ? document.activeElement.value : '';
      clear(se);
      se.appendChild(settingsCard(isHost()));
      if (focused) {
        const ni = se.querySelector('input[type=text]');
        if (ni) {
          ni.value = val;
          ni.focus();
        }
      }
      fill();
      window.scrollTo(0, sc);
    }
  };
}

function viewCountdown() {
  const st = app.state;
  const letterEl = h('div', { class: 'letter-big spin' }, '?');
  const num = h('div', { class: 'count-num js-count' }, '');
  const el = h('div', { class: 'big-center' }, h('div', { class: 'pill' }, 'סיבוב ' + st.round + ' מתוך ' + st.totalRounds), h('h2', null, 'האות היא...'), letterEl, num, h('div', { class: 'muted' }, st.cats.map(c => categoryEmoji(c) + ' ' + c).join('  ·  ')));
  const letters = 'אבגדהוזחטיכלמנסעפצקרשת';
  let n = 0;
  const spin = setInterval(() => {
    n += 1;
    if (!app.state || app.state.phase !== 'countdown' || !letterEl.isConnected) {
      clearInterval(spin);
      return;
    }
    if (n > 15) {
      clearInterval(spin);
      letterEl.className = 'letter-big land';
      letterEl.textContent = app.state.letter;
      sfx.tick();
    } else {
      letterEl.textContent = letters[Math.floor(Math.random() * letters.length)];
      if (n % 2 === 0) sfx.tickLow();
    }
  }, 120);
  return { el, update() {} };
}

function allValid() {
  const st = app.state;
  return st.cats.every(c => {
    const v = app.answers[c] || '';
    return clean(v) && firstLetter(v) === st.letter;
  });
}

function sendAnswers() {
  if (!app.session || !app.state) return;
  app.session.send({ type: 'answers', round: app.state.round, answers: app.answers });
}

function flushAnswers() {
  if (app.sendTimer) {
    clearTimeout(app.sendTimer);
    app.sendTimer = null;
  }
  sendAnswers();
}

function scheduleSend() {
  if (app.sendTimer) clearTimeout(app.sendTimer);
  app.sendTimer = setTimeout(() => {
    app.sendTimer = null;
    sendAnswers();
  }, 350);
}

function doStop() {
  if (!allValid()) return;
  if (app.sendTimer) clearTimeout(app.sendTimer);
  app.session.send({ type: 'stop', round: app.state.round, answers: app.answers });
}

function miniPlayers() {
  const st = app.state;
  const box = h('div', { class: 'mini-players' });
  for (const p of st.players.filter(x => x.active)) {
    const pct = st.cats.length ? Math.round((p.filled / st.cats.length) * 100) : 0;
    box.appendChild(h('div', { class: 'mini' + (p.connected ? '' : ' off') }, avatar(p, 'sm'), h('div', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, p.name), h('div', { class: 'prog' }, h('i', { style: { width: pct + '%' } })), p.stopped ? h('span', { class: 'done' }, '✋') : null));
  }
  return box;
}

function viewPlaying() {
  const st = app.state;
  const active = app.me.active;
  const el = h('div', null);
  const head = h(
    'div',
    { class: 'game-head' },
    h('div', { class: 'row' }, h('div', { class: 'letter-chip' }, st.letter), h('div', { class: 'grow' }, h('div', { style: { fontWeight: 800 } }, 'סיבוב ' + st.round + ' מתוך ' + st.totalRounds), h('div', { class: 'muted small' }, 'כתבו מילים שמתחילות ב-' + st.letter)), h('div', { class: 'timer-num js-timer' }, st.remaining === null ? '∞' : fmtTime(st.remaining))),
    h('div', { class: 'bar' }, h('i', { class: 'js-bar' }))
  );
  el.appendChild(head);
  const banner = h('div', { id: 'stop-banner' });
  el.appendChild(banner);
  const players = h('div', { id: 'mini-box' }, miniPlayers());
  el.appendChild(players);
  app.inputs = {};
  if (!active) {
    el.appendChild(h('div', { class: 'waiting' }, '⏳ הצטרפת באמצע סיבוב. מחכים לסיבוב הבא כדי שתוכלו לשחק!'));
  } else {
    const form = h('div', { class: 'card' });
    st.cats.forEach((cat, i) => {
      const input = h('input', {
        type: 'text',
        maxlength: '40',
        lang: 'he',
        autocomplete: 'off',
        autocapitalize: 'off',
        autocorrect: 'off',
        spellcheck: 'false',
        enterkeyhint: i === st.cats.length - 1 ? 'done' : 'next',
        placeholder: 'מתחיל ב-' + st.letter,
        value: app.answers[cat] || '',
        onInput: e => {
          app.answers[cat] = e.target.value;
          store.sset('eretz-answers', { code: st.code, round: st.round, answers: app.answers });
          refreshInputs();
          scheduleSend();
        },
        onBlur: () => flushAnswers(),
        onKeydown: e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            const next = st.cats[i + 1];
            if (next && app.inputs[next]) app.inputs[next].focus();
            else if (allValid()) doStop();
          }
        }
      });
      app.inputs[cat] = input;
      form.appendChild(h('div', { class: 'field' }, h('div', { class: 'cat' }, h('em', null, categoryEmoji(cat)), cat), h('div', { class: 'grow' }, input)));
    });
    el.appendChild(form);
    el.appendChild(h('div', { class: 'sticky-actions' }, h('div', { class: 'inner' }, h('button', { class: 'btn accent big grow', id: 'stop-btn', onClick: doStop }, '✋ סיימתי!'), isHost() ? h('button', { class: 'btn big', onClick: () => app.session.send({ type: 'forceEnd' }), title: 'סיים את הסיבוב לכולם' }, '⏹') : null)));
  }
  const refreshInputs = () => {
    for (const cat of st.cats) {
      const input = app.inputs[cat];
      if (!input) continue;
      const v = app.answers[cat] || '';
      input.classList.remove('bad', 'good');
      if (clean(v)) input.classList.add(firstLetter(v) === st.letter ? 'good' : 'bad');
    }
    const btn = el.querySelector('#stop-btn');
    if (btn) btn.disabled = !allValid() || app.state.phase !== 'playing';
  };
  const update = () => {
    const s = app.state;
    clear(players);
    players.appendChild(miniPlayers());
    clear(banner);
    if (s.phase === 'collecting') banner.appendChild(h('div', { class: 'stop-banner' }, '⌛ אוספים תשובות...'));
    else if (s.stopper) {
      const p = playerOf(s.stopper);
      const mine = s.stopper === app.session.selfId;
      banner.appendChild(h('div', { class: 'stop-banner' }, mine ? '✋ עצרת! לכולם נשארו ' : '✋ ' + (p ? p.name : '') + ' סיים/ה! נשארו ', h('span', { class: 'js-timer-inline' }, s.remaining === null ? '' : Math.ceil(s.remaining / 1000)), ' שניות'));
    }
    refreshInputs();
  };
  update();
  return {
    el,
    update,
    after() {
      if (active && st.phase === 'playing') {
        const first = st.cats.find(c => !(app.answers[c] || ''));
        const target = app.inputs[first] || app.inputs[st.cats[0]];
        if (target && window.matchMedia('(min-width: 700px)').matches) target.focus();
      }
    }
  };
}

function dupMap(entries) {
  const m = {};
  for (const e of entries) if (e.status === 'ok') m[fold(e.text)] = (m[fold(e.text)] || 0) + 1;
  return m;
}

function viewReview() {
  const st = app.state;
  const rv = st.review;
  const me = app.session.selfId;
  const active = app.me.active;
  const el = h('div', null);
  el.appendChild(
    h(
      'div',
      { class: 'game-head' },
      h('div', { class: 'row' }, h('div', { class: 'letter-chip' }, st.letter), h('div', { class: 'grow' }, h('div', { style: { fontWeight: 800 } }, 'בדיקת תשובות'), h('div', { class: 'muted small' }, 'לחצו 👎 על תשובה שלא נראית נכונה')), h('div', { class: 'timer-num js-timer' }, st.remaining === null ? '' : fmtTime(st.remaining))),
      h('div', { class: 'bar' }, h('i', { class: 'js-bar' }))
    )
  );
  for (const c of rv.cats) {
    const dups = dupMap(c.entries);
    const list = h('div', { class: 'entries' });
    for (const e of c.entries) {
      const p = playerOf(e.pid);
      if (!p) continue;
      const mine = e.pid === me;
      const iDisputed = e.disputes.includes(me);
      const cls = 'entry ' + e.status + (e.rejected ? ' rejected' : '') + (mine ? ' mine' : '');
      const badges = [];
      if (e.status === 'ok' && e.dict) badges.push(h('span', { class: 'badge ok' }, '✓ במילון'));
      if (e.status === 'ok' && dups[fold(e.text)] > 1) badges.push(h('span', { class: 'badge dup' }, 'זהה ל-' + (dups[fold(e.text)] - 1)));
      if (e.status === 'badletter') badges.push(h('span', { class: 'badge bad' }, 'לא מתחיל ב-' + st.letter));
      if (e.rejected) badges.push(h('span', { class: 'badge bad' }, 'נפסל'));
      const canVote = active && e.status === 'ok' && !mine;
      list.appendChild(
        h(
          'div',
          { class: cls },
          avatar(p, 'sm'),
          h('div', { class: 'txt' }, e.status === 'empty' ? '—' : e.text, h('span', { class: 'who' }, mine ? 'אני' : p.name)),
          h('div', { class: 'row', style: { gap: '6px', flexWrap: 'nowrap' } }, badges),
          e.status === 'ok'
            ? canVote
              ? h(
                  'button',
                  {
                    class: 'dispute' + (iDisputed ? ' on' : ''),
                    title: 'לפסול תשובה',
                    onClick: () => {
                      sfx.vote();
                      app.session.send({ type: 'vote', cat: c.cat, target: e.pid, on: !iDisputed });
                    }
                  },
                  '👎',
                  e.disputes.length ? h('span', null, e.disputes.length) : null
                )
              : e.disputes.length
              ? h('span', { class: 'badge bad' }, '👎 ' + e.disputes.length)
              : null
            : null
        )
      );
    }
    el.appendChild(h('div', { class: 'card cat-card' }, h('h3', null, categoryEmoji(c.cat) + ' ' + c.cat), list));
  }
  el.appendChild(
    h(
      'div',
      { class: 'card' },
      h('div', { class: 'muted small center', style: { marginBottom: '8px' } }, 'תגובות לחברים'),
      h(
        'div',
        { class: 'reactions' },
        REACTIONS.map(r =>
          h(
            'button',
            {
              onClick: () => app.session.send({ type: 'react', emoji: r })
            },
            r
          )
        )
      )
    )
  );
  const readyCount = rv.ready.length;
  const activeCount = st.players.filter(p => p.active && p.connected).length;
  const iReady = rv.ready.includes(me);
  el.appendChild(
    h(
      'div',
      { class: 'sticky-actions' },
      h(
        'div',
        { class: 'inner' },
        active
          ? h(
              'button',
              {
                class: 'btn big grow ' + (iReady ? '' : 'ok'),
                onClick: () => app.session.send({ type: 'ready', on: !iReady })
              },
              iReady ? '✔ מוכן (' + readyCount + '/' + activeCount + ') · לחצו לביטול' : '✔ סיימתי לבדוק'
            )
          : h('div', { class: 'waiting grow', style: { margin: 0 } }, 'מחכים לסיבוב הבא'),
        isHost() ? h('button', { class: 'btn big', title: 'דלג לתוצאות', onClick: () => app.session.send({ type: 'skipReview' }) }, '⏭') : null
      )
    )
  );
  app.reviewSig = reviewSignature(st);
  return {
    el,
    update() {
      const sig = reviewSignature(app.state);
      if (sig === app.reviewSig) return;
      route(true);
    }
  };
}

function reviewSignature(st) {
  return JSON.stringify([st.review, st.players.map(p => [p.id, p.connected, p.active, p.ready])]);
}

function rankList(players) {
  const sorted = players.slice().sort((a, b) => b.score - a.score);
  let rank = 0;
  let last = null;
  return sorted.map((p, i) => {
    if (p.score !== last) {
      rank = i + 1;
      last = p.score;
    }
    return { p, rank };
  });
}

function medal(rank) {
  return rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : rank;
}

function viewResults() {
  const st = app.state;
  const r = st.results;
  const me = app.session.selfId;
  const pids = Object.keys(r.detail);
  const el = h('div', null, topbar('תוצאות סיבוב ' + r.round + ' · אות ' + r.letter, true));
  const head = h('tr', null, h('th', null, ''), pids.map(pid => {
    const p = playerOf(pid);
    return h('th', null, p ? avatar(p, 'sm') : '', h('div', { class: 'small' }, p ? p.name : '?'));
  }));
  const body = r.cats.map(cat =>
    h(
      'tr',
      null,
      h('td', null, categoryEmoji(cat) + ' ' + cat),
      pids.map(pid => {
        const d = r.detail[pid][cat];
        const label = d.kind === 'empty' ? '—' : d.text;
        const ptsText = d.kind === 'rejected' ? 'נפסל' : d.kind === 'badletter' ? 'אות שגויה' : d.kind === 'empty' ? '0' : '+' + d.pts;
        return h('td', { class: 'cell k-' + d.kind }, h('div', { class: 'w' }, label), h('span', { class: 'p' }, ptsText));
      })
    )
  );
  const bonusRow = Object.keys(r.bonus).length
    ? h('tr', null, h('td', null, '✋ בונוס עצירה'), pids.map(pid => h('td', null, r.bonus[pid] ? h('span', { class: 'cell k-unique' }, h('span', { class: 'p' }, '+' + r.bonus[pid])) : '')))
    : null;
  const totalRow = h('tr', null, h('td', null, 'סה״כ סיבוב'), pids.map(pid => h('td', { style: { fontWeight: 900, fontSize: '1.2rem' } }, r.scores[pid])));
  el.appendChild(h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'res' }, h('thead', null, head), h('tbody', null, body, bonusRow, totalRow)))));
  const best = Math.max(...pids.map(p => r.scores[p]));
  const winners = pids.filter(p => r.scores[p] === best && best > 0).map(p => playerOf(p)).filter(Boolean);
  if (winners.length) el.appendChild(h('div', { class: 'card center' }, '👑 המנצח/ת בסיבוב: ', h('b', null, winners.map(w => w.emoji + ' ' + w.name).join(' , ')), ' עם ' + best + ' נקודות'));
  const board = h('div', { class: 'board' });
  for (const { p, rank } of rankList(st.players)) {
    const d = r.scores[p.id];
    board.appendChild(h('div', { class: 'item' + (p.id === me ? ' me' : '') }, h('div', { class: 'rank' }, medal(rank)), avatar(p, 'sm'), h('div', { class: 'grow', style: { fontWeight: 700 } }, p.name), d ? h('div', { class: 'delta' }, '+' + d) : null, h('div', { class: 'score' }, p.score)));
  }
  el.appendChild(h('div', { class: 'card' }, h('h3', null, '🏆 טבלת ניקוד'), board));
  const last = st.round >= st.totalRounds;
  el.appendChild(
    h(
      'div',
      { class: 'sticky-actions' },
      h(
        'div',
        { class: 'inner' },
        isHost()
          ? [
              h('button', { class: 'btn primary big grow', onClick: () => app.session.send({ type: 'next' }) }, last ? '🏁 לתוצאות הסופיות' : '▶ סיבוב הבא (' + (st.round + 1) + '/' + st.totalRounds + ')'),
              last ? null : h('button', { class: 'btn big', title: 'סיום המשחק', onClick: () => app.session.send({ type: 'finish' }) }, '🏁')
            ]
          : h('div', { class: 'waiting grow', style: { margin: 0 } }, '⏳ ממתינים שהמארח ימשיך...')
      )
    )
  );
  return { el, update() {} };
}

function viewFinal() {
  const st = app.state;
  const me = app.session.selfId;
  const ranked = rankList(st.players);
  const top = ranked.filter(x => x.rank <= 3).slice(0, 3);
  const order = [top[1], top[0], top[2]].filter(Boolean);
  const el = h('div', null, topbar('סיום המשחק', true));
  const winnersText = ranked.filter(x => x.rank === 1).map(x => x.p.name).join(' ו');
  el.appendChild(h('div', { class: 'card center' }, h('div', { style: { fontSize: '3rem' } }, '🏆'), h('h2', null, 'המנצח/ת: ' + winnersText), h('div', { class: 'muted' }, ranked.length > 1 ? 'כל הכבוד לכולם, היה משחק מעולה!' : 'משחק יחיד, עכשיו תנסו עם חברים!')));
  const pod = h('div', { class: 'podium' });
  for (const x of order) {
    const cls = 'p' + x.rank;
    pod.appendChild(h('div', { class: 'spot ' + cls }, x.rank === 1 ? h('div', { class: 'crown' }, '👑') : null, avatar(x.p), h('div', { style: { fontWeight: 800 } }, x.p.name), h('div', { class: 'block' }, x.p.score)));
  }
  el.appendChild(h('div', { class: 'card' }, pod));
  const rest = ranked.filter(x => x.rank > 3);
  const board = h('div', { class: 'board' });
  for (const { p, rank } of rest) board.appendChild(h('div', { class: 'item' + (p.id === me ? ' me' : '') }, h('div', { class: 'rank' }, rank), avatar(p, 'sm'), h('div', { class: 'grow', style: { fontWeight: 700 } }, p.name), h('div', { class: 'score' }, p.score)));
  if (rest.length) el.appendChild(h('div', { class: 'card' }, h('h3', null, 'שאר השחקנים'), board));
  const aw = st.awards || {};
  const awards = [];
  const add = (icon, title, a, suffix) => {
    if (!a) return;
    const p = playerOf(a.pid);
    if (!p) return;
    awards.push(h('div', { class: 'award' }, h('div', { class: 'ic' }, icon), h('div', { class: 't' }, title), h('div', null, p.emoji + ' ' + p.name), h('div', { class: 'muted small' }, a.value + ' ' + suffix)));
  };
  add('🦄', 'הכי יצירתי', aw.creative, 'תשובות ייחודיות');
  add('⚡', 'הכי מהיר', aw.fast, 'עצירות');
  add('🎯', 'הכי מדויק', aw.accurate, 'תשובות תקינות');
  add('💥', 'הסיבוב הכי חזק', aw.bestRound, 'נקודות בסיבוב אחד');
  if (awards.length) el.appendChild(h('div', { class: 'card' }, h('h3', null, '🎖️ פרסים'), h('div', { class: 'awards' }, awards)));
  el.appendChild(
    h(
      'div',
      { class: 'sticky-actions' },
      h(
        'div',
        { class: 'inner' },
        isHost() ? h('button', { class: 'btn primary big grow', onClick: () => app.session.send({ type: 'again' }) }, '🔁 משחק חוזר באותו חדר') : h('div', { class: 'waiting grow', style: { margin: 0 } }, '⏳ ממתינים למארח להתחיל משחק חדש...'),
        h('button', { class: 'btn big', onClick: () => leaveRoom('') }, '🚪')
      )
    )
  );
  return { el, update() {} };
}

function renderChat() {
  const dock = document.getElementById('chat-dock');
  if (!app.session || !app.state) {
    dock.textContent = '';
    return;
  }
  const had = dock.querySelector('.chat-msgs');
  const stick = had ? had.scrollHeight - had.scrollTop - had.clientHeight < 40 : true;
  const typed = dock.querySelector('input') ? dock.querySelector('input').value : '';
  const hadFocus = dock.querySelector('input') && document.activeElement === dock.querySelector('input');
  clear(dock);
  dock.appendChild(
    h(
      'button',
      {
        class: 'chat-fab',
        title: 'צ׳אט',
        onClick: () => {
          app.chatOpen = !app.chatOpen;
          if (app.chatOpen) app.unread = 0;
          renderChat();
          const m = dock.querySelector('.chat-msgs');
          if (m) m.scrollTop = m.scrollHeight;
        }
      },
      '💬',
      app.unread ? h('span', { class: 'dot' }, app.unread) : null
    )
  );
  if (!app.chatOpen) return;
  const msgs = h('div', { class: 'chat-msgs' });
  if (!app.chat.length) msgs.appendChild(h('div', { class: 'empty-note' }, 'עוד לא כתבו כלום. תגידו שלום 👋'));
  for (const m of app.chat) {
    const mine = m.from === app.session.selfId;
    msgs.appendChild(h('div', { class: 'msg' + (mine ? ' mine' : '') }, mine ? null : h('span', { class: 'who' }, m.emoji + ' ' + m.name), m.text));
  }
  const input = h('input', {
    type: 'text',
    maxlength: '200',
    placeholder: 'כתבו הודעה...',
    autocomplete: 'off',
    value: typed,
    onKeydown: e => {
      if (e.key === 'Enter') send();
    }
  });
  const send = () => {
    const t = input.value.trim();
    if (!t) return;
    app.session.send({ type: 'chat', text: t });
    input.value = '';
  };
  dock.appendChild(
    h(
      'div',
      { class: 'chat-panel' },
      h('header', null, 'צ׳אט החדר', h('button', { class: 'btn tiny ghost', onClick: () => {
        app.chatOpen = false;
        renderChat();
      } }, '✕')),
      msgs,
      h('div', { class: 'chat-form' }, h('div', { class: 'grow' }, input), h('button', { class: 'btn primary', onClick: send }, 'שלח'))
    )
  );
  if (stick) msgs.scrollTop = msgs.scrollHeight;
  else if (had) msgs.scrollTop = had.scrollTop;
  if (hadFocus) input.focus();
}

function tickUI() {
  const st = app.state;
  if (!st || app.endLocal === null) return;
  const rem = Math.max(0, app.endLocal - Date.now());
  const sec = Math.ceil(rem / 1000);
  const timers = document.querySelectorAll('.js-timer');
  timers.forEach(t => {
    t.textContent = fmtTime(rem);
    t.classList.toggle('low', st.phase === 'playing' && sec <= 10);
  });
  document.querySelectorAll('.js-timer-inline').forEach(t => {
    t.textContent = sec;
  });
  document.querySelectorAll('.js-count').forEach(t => {
    const s = Math.ceil(rem / 1000);
    t.textContent = s <= 3 && s > 0 ? s : '';
  });
  const bar = document.querySelector('.js-bar');
  if (bar && st.phaseTotal > 0) bar.style.transform = 'scaleX(' + Math.min(1, rem / st.phaseTotal) + ')';
  if (sec !== app.lastSec) {
    app.lastSec = sec;
    if (st.phase === 'playing' && sec <= 5 && sec > 0) sfx.tick();
    if (st.phase === 'countdown' && sec <= 3 && sec > 0) sfx.tick();
    if (st.phase === 'review' && sec <= 5 && sec > 0) sfx.tickLow();
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (app.session) requestWake();
    if (app.state && app.state.phase === 'playing') flushAnswers();
  } else if (app.state && app.state.phase === 'playing') flushAnswers();
});

window.addEventListener('beforeunload', () => {
  if (app.session && app.session.isHost && app.session.game) {
    store.set('eretz-host', { code: app.session.code, token: app.session.selfId, ts: Date.now(), data: app.session.game.serialize() });
  }
});

setInterval(tickUI, 100);
applyTheme();

(async function boot() {
  const clientSaved = store.sget('eretz-client', null);
  const params = new URLSearchParams(location.search);
  const urlCode = normalizeCode(params.get('room') || '');
  if (clientSaved && clientSaved.code && app.profile.name && (!urlCode || urlCode === clientSaved.code)) {
    await joinRoom(clientSaved.code, true);
    return;
  }
  renderHome();
  if (urlCode && app.profile.name) toast('הקוד ' + urlCode + ' מוכן, לחצו הצטרפות');
})();

window.__eretz = app;
