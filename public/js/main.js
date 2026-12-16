import { app, auth } from './state.js';
import { Conn } from './net.js';
import { CATEGORIES, firstLetter, clean, fold, isWord } from './words.js';
import { categoryEmoji, MAX_PLAYERS, MAX_CATEGORIES } from './game.js';
import { h, clear, store, sfx, isSoundOn, setSound, confetti, toast, floatEmoji, fmtTime, copyText, modal, vibrate, fmtNum } from './util.js';
import { avatarEl as avatar, nameEl } from './ui.js';
import { showSplash } from './splash.js';
import { startAmbient } from './ambient.js';
import { showLoader, hideLoader } from './loader.js';
import { reportBtn } from './reports.js';
import { inviteModal, addFriendBtn, friendIds } from './friends.js';
import { renderLoading, renderAuth, renderHub, refreshHub, handleHubMessages, logout, stopOwnerPoll } from './screens.js';

const REACTIONS = ['😂', '🔥', '👏', '🤔', '😱', '❤️', '🙄', '🤮'];
const root = document.getElementById('app');
const BOT_LEVEL_LABEL = { easy: 'קל', medium: 'בינוני', hard: 'קשה' };
let updatePoll = null;

function applyTheme() {
  const t = store.get('eretz-theme', null);
  const dark = t ? t === 'dark' : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

function applySkin() {
  const t = app.user && app.user.equipped ? app.user.equipped.theme : '';
  document.documentElement.setAttribute('data-skin', t || '');
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme');
  store.set('eretz-theme', cur === 'dark' ? 'light' : 'dark');
  applyTheme();
  if (app.state) route(true);
  else if (app.screen === 'hub') renderHub();
  else if (app.screen === 'auth') renderAuth();
}

function isHost() {
  return !!app.state && !!app.session && app.state.hostId === app.session.selfId;
}

function playerOf(id) {
  return app.state ? app.state.players.find(p => p.id === id) : null;
}

function showRules() {
  modal(
    'איך משחקים?',
    h(
      'div',
      null,
      h('p', null, 'בכל סיבוב יוצאת אות אקראית. צריך למלא לכל קטגוריה מילה שמתחילה באות הזאת, לפני שהזמן נגמר.'),
      h(
        'ol',
        null,
        h('li', null, 'הסיבוב נגמר כשהטיימר מגיע לאפס, אז אפשר לשפר תשובות עד הרגע האחרון.'),
        h('li', null, 'אחרי הסיבוב כולם רואים את כל התשובות. אפשר ללחוץ 👎 על תשובה שנראית לכם לא נכונה. אם רוב השחקנים מסכימים, התשובה נפסלת.'),
        h('li', null, 'תשובות שנמצאות במילון של המשחק מסומנות ב-✓ וקשה לפסול אותן (צריך שכל השחקנים יסכימו).')
      ),
      h('h3', { style: { margin: '12px 0 6px' } }, 'ניקוד'),
      h('ul', null, h('li', null, '10 נקודות: תשובה נכונה שרק אתם כתבתם'), h('li', null, '5 נקודות: תשובה נכונה שגם שחקן אחר כתב'), h('li', null, '0 נקודות: ריק, לא מתחיל באות או נפסל')),
      h('h3', { style: { margin: '12px 0 6px' } }, 'מטבעות ופריטים'),
      h(
        'ul',
        null,
        h('li', null, 'בסוף כל משחק מקבלים מטבעות וניסיון. ניצחון נותן בונוס גדול.'),
        h('li', null, 'משחק נגד בוטים נותן 40% מהרווח הרגיל.'),
        h('li', null, '💡 רמז חושף את תחילת מילה נכונה. ✖️ כפל מכפיל קטגוריה אחת. 🛡️ מגן מציל תשובה מפסילה בבדיקה.'),
        h('li', null, 'בחנות קונים אווטארים, מסגרות, אפקטים, תארים וצבעים.')
      )
    )
  );
}

function confirmLogout() {
  modal('להתנתק?', h('p', null, 'תמיד אפשר להתחבר שוב עם האימייל והסיסמה.'), close => [
    h('button', { class: 'btn', onClick: close }, 'ביטול'),
    h(
      'button',
      {
        class: 'btn accent',
        onClick: () => {
          close();
          resetRoom();
          logout();
        }
      },
      'התנתקות'
    )
  ]);
}

function topbar(title, inRoom) {
  const bar = h('div', { class: 'topbar' });
  if (inRoom) bar.appendChild(h('button', { class: 'icon-btn', title: 'יציאה', onClick: confirmLeave }, '🚪'));
  else if (app.user) bar.appendChild(h('button', { class: 'icon-btn', title: 'התנתקות', onClick: confirmLogout }, '🔒'));
  bar.appendChild(h('div', { class: 'title' }, title || (inRoom ? '' : h('span', { class: 'mini-logo' }, 'ארץ עיר'))));
  bar.appendChild(h('button', { class: 'icon-btn', title: 'חוקים', onClick: showRules }, '❓'));
  if (app.user) bar.appendChild(reportBtn());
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
app.topbar = topbar;

function confirmLeave() {
  if (!app.session) return;
  const playing = app.state && !['lobby', 'final'].includes(app.state.phase);
  modal(playing ? 'לפרוש מהמשחק?' : 'לצאת מהחדר?', h('p', null, playing ? 'תחזרו ללובי, ההשתתפות שלכם במשחק תיגמר ולא תקבלו רווח ממנו. שאר השחקנים ימשיכו לשחק.' : isHost() ? 'המארח יעבור לשחקן אחר.' : 'אפשר תמיד להצטרף שוב עם הקוד.'), close => [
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
      playing ? 'פרישה' : 'יציאה'
    )
  ]);
}

function spectatorBar() {
  const st = app.state;
  return h(
    'div',
    { class: 'spec-bar' },
    h('span', { class: 'grow' }, '👀 אתם צופים בחדר ולא משתתפים במשחק'),
    h('button', { class: 'btn tiny primary', onClick: () => app.session.send({ type: 'becomePlayer' }) }, st.players.length >= (st.maxPlayers || MAX_PLAYERS) ? 'החדר מלא' : '🎮 הצטרפות כשחקן')
  );
}

function spectatorChips(withKick) {
  const st = app.state;
  const list = st.spectators || [];
  if (!list.length) return null;
  const box = h('div', { class: 'spec-chips' });
  for (const s of list) {
    box.appendChild(h('span', { class: 'spec-chip' + (s.connected ? '' : ' off') }, s.emoji + ' ' + s.name, withKick ? h('button', { title: 'הוצא מהחדר', onClick: () => app.session.send({ type: 'kick', target: s.id }) }, '✕') : null));
  }
  return h('div', { class: 'setting' }, h('label', { class: 'lbl' }, '👀 צופים (' + list.length + ')'), box);
}

function leaveBtn() {
  return h('button', { class: 'icon-btn leave-btn', title: 'פרישה מהמשחק', onClick: confirmLeave }, '🚪');
}

function resetRoom() {
  app.session = null;
  app.state = null;
  app.me = null;
  app.viewKey = null;
  app.view = null;
  app.chat = [];
  app.unread = 0;
  app.chatOpen = false;
  app.endLocal = null;
  app.autoLocal = null;
  app.searchLocal = null;
  app.hints = {};
  app.doubleCat = null;
  app.shieldCat = null;
  app.answers = {};
  releaseWake();
  document.getElementById('conn-banner').hidden = true;
  document.getElementById('chat-dock').textContent = '';
}

function leaveRoom(message, skipSend) {
  if (!skipSend) app.conn.send({ type: 'leaveRoom' });
  resetRoom();
  history.replaceState(null, '', location.pathname);
  renderHub();
  if (message) toast(message, 'warn');
}

function makeSession(code) {
  return {
    code,
    selfId: app.user.uid,
    send: m => app.conn.send({ type: 'room', m })
  };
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

function sendSettings(patch) {
  const merged = Object.assign({}, app.state.settings, patch);
  app.state.settings = merged;
  app.session.send({ type: 'settings', settings: merged });
  if (app.view && app.view.update) app.view.update();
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

function doneBox() {
  const st = app.state;
  const box = h('div', { id: 'done-box' });
  if (st.phase !== 'playing' || !app.me || !app.me.active) return box;
  const me = app.session.selfId;
  const ids = st.doneIds || [];
  const mine = ids.includes(me);
  const have = ids.length;
  const need = st.doneNeed || 0;
  box.appendChild(
    h(
      'button',
      {
        class: 'btn done-btn' + (mine ? ' on' : ''),
        onClick: () => {
          sfx.click();
          flushAnswers();
          app.session.send({ type: 'done', on: !mine });
        }
      },
      (mine ? '↩️ ביטול סיום' : '✅ סיימתי') + ' (' + Math.min(have, need) + '/' + need + ')'
    )
  );
  if (mine && need > have) box.appendChild(h('div', { class: 'muted small center', style: { marginTop: '6px' } }, 'מחכים לשאר השחקנים, או לסוף הטיימר'));
  return box;
}

function rerollBox() {
  const st = app.state;
  const box = h('div', { id: 'reroll-box' });
  const me = app.session.selfId;
  if (!st.rerollOpen || !app.me || !app.me.active) return box;
  const voters = st.players.filter(p => !p.bot && p.active && p.connected).length;
  const votes = st.rerollVotes.length;
  const need = Math.floor(voters / 2) + 1;
  const iVoted = st.rerollVotes.includes(me);
  box.appendChild(
    h(
      'button',
      {
        class: 'btn reroll' + (iVoted ? ' on' : ''),
        onClick: () => {
          sfx.click();
          app.session.send({ type: 'rerollLetter', on: !iVoted });
        }
      },
      '🎲 ' + (iVoted ? 'ביטול הצבעה' : 'להגריל אות מחדש') + ' (' + votes + '/' + need + ')' + (st.rerollLeft > 1 ? ' · נשארו ' + st.rerollLeft : '')
    )
  );
  return box;
}

function viewCountdown() {
  const st = app.state;
  const letterEl = h('div', { class: 'letter-big spin' }, '?');
  const num = h('div', { class: 'count-num js-count' }, '');
  const el = h('div', { class: 'big-center' }, h('div', { class: 'pill' }, 'סיבוב ' + st.round + ' מתוך ' + st.totalRounds), h('h2', null, 'האות היא...'), letterEl, num, h('div', { class: 'muted' }, st.cats.map(c => categoryEmoji(c) + ' ' + c).join('  ·  ')), h('div', { id: 'reroll-slot' }, rerollBox()), h('button', { class: 'btn tiny', style: { marginTop: '18px' }, onClick: confirmLeave }, '🚪 פרישה מהמשחק'));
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
  let lastSig = JSON.stringify([st.rerollOpen, st.rerollVotes]);
  return {
    el,
    update() {
      const sig = JSON.stringify([app.state.rerollOpen, app.state.rerollVotes, app.state.players.length]);
      if (sig === lastSig) return;
      lastSig = sig;
      const slot = el.querySelector('#reroll-slot');
      clear(slot);
      slot.appendChild(rerollBox());
    }
  };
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

function handleMsg(msg) {
  if (!msg) return;
  switch (msg.type) {
    case 'state':
      onState(msg.state);
      break;
    case 'chat':
      app.chat.push(msg.entry);
      if (app.chat.length > 80) app.chat.shift();
      if (msg.entry.from !== app.session.selfId && !app.chatOpen) {
        app.unread += 1;
        sfx.chat();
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
    case 'hint':
      app.hints[msg.cat] = msg.text;
      sfx.click();
      if (app.view && app.view.update) app.view.update();
      break;
    case 'itemUsed':
      if (msg.item === 'double') app.doubleCat = msg.cat;
      if (msg.item === 'shield') app.shieldCat = msg.cat;
      sfx.vote();
      if (app.view && app.view.update) app.view.update();
      break;
    case 'notice':
      toast(msg.text, 'warn');
      break;
    case 'myAnswers':
      if (app.state && msg.round === app.state.round && msg.answers) {
        let changed = false;
        for (const c of Object.keys(msg.answers)) {
          if (msg.answers[c] && !app.answers[c]) {
            app.answers[c] = msg.answers[c];
            if (app.inputs[c]) app.inputs[c].value = msg.answers[c];
            changed = true;
          }
        }
        if (changed && app.view && app.view.update) app.view.update();
      }
      break;
    case 'kicked':
      leaveRoom('הוצאת מהחדר', true);
      break;
  }
}

function onState(state) {
  const prev = app.state;
  app.state = state;
  app.endLocal = state.remaining === null ? null : Date.now() + state.remaining;
  app.autoLocal = state.autoStart === null || state.autoStart === undefined ? null : Date.now() + state.autoStart;
  app.searchLocal = state.searchLeft === null || state.searchLeft === undefined ? null : Date.now() + state.searchLeft;
  app.me = state.players.find(p => p.id === app.session.selfId) || null;
  if (!app.me) {
    const sp = (state.spectators || []).find(s => s.id === app.session.selfId);
    if (sp) app.me = Object.assign({}, sp, { active: false, spectator: true, isHost: false, score: 0 });
  }
  if (!app.me) {
    leaveRoom('את/ה לא בחדר יותר', true);
    return;
  }
  const specNow = !!app.me.spectator;
  const specChanged = app.wasSpec !== undefined && app.wasSpec !== specNow;
  app.wasSpec = specNow;
  const key = state.phase + ':' + (state.phase === 'lobby' ? 0 : state.round) + (state.phase === 'countdown' || state.phase === 'playing' || state.phase === 'collecting' ? ':' + state.letter : '');
  if (key !== app.viewKey) {
    onPhaseChange(prev, state);
    app.viewKey = key;
    route(true);
  } else if (specChanged) {
    route(true);
  } else {
    route(false);
  }
  if (!document.querySelector('.chat-fab')) renderChat();
}

function restoreAnswers(state) {
  const saved = store.sget('eretz-answers', null);
  if (saved && saved.code === state.code && saved.round === state.round && saved.answers) return saved.answers;
  return {};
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
    app.hints = {};
    app.doubleCat = null;
    app.shieldCat = null;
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
  } else if (state.phase === 'lobby' && before && before !== 'lobby') {
    app.answers = {};
    app.hints = {};
    app.doubleCat = null;
    app.shieldCat = null;
  }
}

function editName() {
  const input = h('input', { type: 'text', maxlength: '14', value: app.user.name });
  modal('שינוי שם', input, close => [
    h('button', { class: 'btn', onClick: close }, 'ביטול'),
    h(
      'button',
      {
        class: 'btn primary',
        onClick: () => {
          const v = input.value.trim();
          if (v.length < 2) return toast('השם קצר מדי', 'warn');
          app.conn.send({ type: 'profile', name: v });
          close();
        }
      },
      'שמירה'
    )
  ]);
}

function settingsCard(editable) {
  const s = app.state.settings;
  const locked = app.state.locked;
  editable = editable && !locked;
  const card = h('div', { class: 'card', id: 'settings-card' }, h('h3', null, '⚙️ הגדרות משחק', editable ? null : h('span', { class: 'muted small' }, locked ? '(משחק מהיר, הגדרות קבועות)' : '(המארח קובע)')));
  card.appendChild(h('div', { class: 'setting' }, h('label', { class: 'lbl' }, 'מספר סיבובים'), chipGroup([1, 2, 3, 4, 5, 6, 8, 10], s.rounds, editable, x => x, v => sendSettings({ rounds: v }))));
  card.appendChild(h('div', { class: 'setting' }, h('label', { class: 'lbl' }, 'זמן לסיבוב'), chipGroup([60, 90, 120, 180, 240, 300], s.roundTime, editable, x => (x < 120 ? x + ' שנ׳' : x / 60 + ' דק׳'), v => sendSettings({ roundTime: v }))));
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
  card.appendChild(h('div', { class: 'setting' }, h('label', { class: 'lbl' }, 'מספר משתתפים מקסימלי'), chipGroup([2, 3, 4, 5, 6, 8, 10, 12].filter(x => x >= Math.max(2, app.state.players.length) || x === s.maxPlayers), s.maxPlayers, editable, x => x, v => sendSettings({ maxPlayers: v }))));
  card.appendChild(h('div', { class: 'setting' }, h('label', { class: 'lbl' }, 'הגרלת אות מחדש בהצבעת רוב (פעמים בכל סיבוב)'), chipGroup([0, 1, 2, 3, 5], s.rerollCount === undefined ? 1 : s.rerollCount, editable, x => (x === 0 ? 'ללא' : x), v => sendSettings({ rerollCount: v }))));
  if (!app.state.isPublic) card.appendChild(toggleRow('אפשר צופים', 'אנשים שמצטרפים כצופים רואים את המשחק בלי לשחק, ויכולים לעבור לשחק כשיש מקום', s.spectators !== false, editable, v => sendSettings({ spectators: v })));
  card.appendChild(toggleRow('פסילה אוטומטית של מילים שלא נמצאו', 'מילה שלא קיימת במילון או באינטרנט נפסלת מיד. אם אי אפשר לבדוק, היא נשארת תקפה', s.autoReject !== false, editable, v => sendSettings({ autoReject: v })));
  card.appendChild(toggleRow('אותיות קשות', 'כולל ו׳, ז׳, ט׳, ע׳, צ׳, ג׳ בהגרלה', s.hardLetters, editable, v => sendSettings({ hardLetters: v })));
  card.appendChild(h('div', { class: 'setting', style: { marginTop: '14px' } }, h('label', { class: 'lbl' }, 'זמן לבדיקת תשובות'), chipGroup([20, 30, 45, 60, 90], s.reviewTime, editable, x => x + ' שנ׳', v => sendSettings({ reviewTime: v }))));
  return card;
}

function botsCard() {
  const st = app.state;
  if (!isHost() || st.isPublic) return null;
  const full = st.players.length >= (st.maxPlayers || MAX_PLAYERS);
  const add = level => {
    sfx.click();
    app.session.send({ type: 'addBot', level });
  };
  return h(
    'div',
    { class: 'card' },
    h('h3', null, '🤖 בוטים'),
    h('div', { class: 'muted small', style: { marginBottom: '8px' } }, 'בוטים משלימים אתכם למשחק. משחק עם בוטים נותן 40% מהרווח הרגיל.'),
    h('div', { class: 'row' }, ['easy', 'medium', 'hard'].map(l => h('button', { class: 'btn', disabled: full, onClick: () => add(l) }, '+ בוט ' + BOT_LEVEL_LABEL[l])))
  );
}

function playersCard(withKick) {
  const st = app.state;
  const box = h('div', { class: 'players' });
  for (const p of st.players) {
    const removable = withKick && p.id !== app.session.selfId;
    box.appendChild(
      h(
        'div',
        { class: 'pl' + (p.id === app.session.selfId ? ' me' : '') + (p.connected ? '' : ' off') },
        avatar(p),
        h('div', { style: { minWidth: 0 } }, h('div', { class: 'nm' }, nameEl(p)), h('div', { class: 'sub' }, p.isHost ? '👑 מארח' : p.bot ? '🤖 בוט' : p.connected ? 'רמה ' + p.level : 'מנותק')),
        addFriendBtn(p),
        removable ? h('button', { class: 'kick', title: p.bot ? 'הסר בוט' : 'הוצא מהחדר', onClick: () => app.session.send(p.bot ? { type: 'removeBot', target: p.id } : { type: 'kick', target: p.id }) }, '✕') : null
      )
    );
  }
  const head = h('h3', null, '👥 שחקנים (' + st.players.length + '/' + (st.maxPlayers || MAX_PLAYERS) + ')');
  if (!st.isPublic) head.appendChild(h('button', { class: 'btn tiny accent', style: { marginInlineStart: 'auto' }, onClick: inviteModal }, '📨 הזמנת חברים'));
  head.appendChild(h('button', { class: 'btn tiny', style: st.isPublic ? { marginInlineStart: 'auto' } : { marginInlineStart: '6px' }, onClick: editName }, '✏️ שם'));
  return h('div', { class: 'card' }, head, box, spectatorChips(withKick));
}

function viewLobby() {
  const st = app.state;
  const host = isHost();
  const el = h('div', null, topbar(st.isPublic ? 'משחק מהיר 🌍' : 'לובי', true));
  if (st.isPublic) {
    el.appendChild(h('div', { class: 'card center' }, h('div', { class: 'muted' }, 'משחקים נגד אנשים מכל העולם'), h('div', { class: 'auto-count js-auto-box' }, ''), h('div', { class: 'muted small' }, 'ממתינים עד 20 דקות שיצטרפו שחקנים. אם אף אחד לא יצטרף, נתחיל עם בוטים (40% מהרווח)')));
  } else {
    el.appendChild(
      h(
        'div',
        { class: 'card center' },
        h('div', { class: 'muted' }, 'קוד החדר'),
        h('div', { class: 'room-code ltr' }, st.code),
        h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '10px' } }, h('button', { class: 'btn primary', onClick: shareLink }, '📤 שליחת הזמנה'), h('button', { class: 'btn', onClick: copyLink }, '🔗 העתקת קישור'), h('button', { class: 'btn', onClick: () => copyText(st.code).then(() => toast('הקוד הועתק')) }, 'העתקת קוד'))
      )
    );
  }
  el.appendChild(h('div', { id: 'lobby-players' }, playersCard(host)));
  const bots = botsCard();
  el.appendChild(h('div', { id: 'lobby-bots' }, bots));
  el.appendChild(h('div', { id: 'lobby-settings' }, settingsCard(host)));
  const actions = h('div', { class: 'sticky-actions' }, h('div', { class: 'inner', id: 'lobby-actions' }));
  el.appendChild(actions);
  const fill = () => {
    const box = actions.querySelector('#lobby-actions');
    clear(box);
    const n = app.state.players.length;
    if (app.state.isPublic) {
      box.appendChild(h('div', { class: 'waiting grow', style: { margin: 0 } }, n < 2 ? '⏳ מחפשים שחקנים...' : '🎮 המשחק יתחיל אוטומטית'));
    } else if (host) {
      box.appendChild(
        h(
          'button',
          {
            class: 'btn primary big grow',
            disabled: n < 2,
            onClick: () => {
              sfx.click();
              app.session.send({ type: 'start' });
            }
          },
          n < 2 ? 'הוסיפו חבר או בוט כדי להתחיל' : '🚀 התחילו משחק! (' + n + ' שחקנים)'
        )
      );
    } else {
      box.appendChild(h('div', { class: 'waiting grow', style: { margin: 0 } }, '⏳ ממתינים שהמארח יתחיל את המשחק...'));
    }
  };
  fill();
  const sigs = {};
  const setSig = (key, val) => {
    const v = JSON.stringify(val);
    if (sigs[key] === v) return false;
    sigs[key] = v;
    return true;
  };
  setSig('pl', [app.state.players, app.state.spectators, app.state.hostId, app.state.maxPlayers, friendIds(), app.friends && app.friends.outgoing.length]);
  setSig('bt', [isHost(), app.state.isPublic, app.state.players.length >= (app.state.maxPlayers || MAX_PLAYERS)]);
  setSig('se', [app.state.settings, app.state.locked, isHost(), app.state.players.length, app.state.isPublic]);
  setSig('ac', [app.state.players.length, isHost(), app.state.isPublic]);
  return {
    el,
    update() {
      const st2 = app.state;
      if (setSig('pl', [st2.players, st2.spectators, st2.hostId, st2.maxPlayers, friendIds(), app.friends && app.friends.outgoing.length])) {
        const pl = el.querySelector('#lobby-players');
        clear(pl);
        pl.appendChild(playersCard(isHost()));
      }
      if (setSig('bt', [isHost(), st2.isPublic, st2.players.length >= (st2.maxPlayers || MAX_PLAYERS)])) {
        const bx = el.querySelector('#lobby-bots');
        clear(bx);
        const b = botsCard();
        if (b) bx.appendChild(b);
      }
      if (setSig('se', [st2.settings, st2.locked, isHost(), st2.players.length, st2.isPublic])) {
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
      }
      if (setSig('ac', [st2.players.length, isHost(), st2.isPublic])) fill();
    }
  };
}

function miniPlayers() {
  const st = app.state;
  const box = h('div', { class: 'mini-players' });
  for (const p of st.players.filter(x => x.active)) {
    const pct = st.cats.length ? Math.round((p.filled / st.cats.length) * 100) : 0;
    box.appendChild(h('div', { class: 'mini' + (p.connected ? '' : ' off') }, avatar(p, 'sm'), h('div', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, p.name), h('div', { class: 'prog' }, h('i', { style: { width: pct + '%' } }))));
  }
  const n = (st.spectators || []).length;
  if (n) box.appendChild(h('div', { class: 'muted small', style: { gridColumn: '1 / -1' } }, '👀 ' + n + (n === 1 ? ' צופה' : ' צופים')));
  return box;
}

function useItem(item, cat) {
  const inv = app.user.inv;
  if (!inv[item] || inv[item] < 1) {
    toast('אין לך מספיק. אפשר לקנות בחנות 🛒', 'warn');
    return;
  }
  app.session.send({ type: 'useItem', item, cat });
}

function viewPlaying() {
  const st = app.state;
  const active = app.me.active;
  const el = h('div', null);
  el.appendChild(
    h(
      'div',
      { class: 'game-head' },
      h('div', { class: 'row' }, h('div', { class: 'letter-chip' }, st.letter), h('div', { class: 'grow' }, h('div', { style: { fontWeight: 800 } }, 'סיבוב ' + st.round + ' מתוך ' + st.totalRounds), h('div', { class: 'muted small' }, 'כתבו מילים שמתחילות ב-' + st.letter)), h('div', { class: 'timer-num js-timer' }, fmtTime(st.remaining || 0)), leaveBtn()),
      h('div', { class: 'bar' }, h('i', { class: 'js-bar' }))
    )
  );
  el.appendChild(h('div', { class: 'float-timer', id: 'float-timer' }, h('div', { class: 'ft-letter' }, st.letter), h('div', { class: 'timer-num js-timer' }, fmtTime(st.remaining || 0)), h('div', { class: 'bar' }, h('i', { class: 'js-bar' }))));
  const banner = h('div', { id: 'stop-banner' });
  el.appendChild(banner);
  const doneSlot = h('div', { id: 'done-slot' }, doneBox());
  const rerollSlot = h('div', { id: 'reroll-slot' }, rerollBox());
  el.appendChild(rerollSlot);
  const players = h('div', { id: 'mini-box' }, miniPlayers());
  el.appendChild(players);
  app.inputs = {};
  const powerBar = h('div', { class: 'power-bar' });
  const hintBoxes = {};
  const dblBtns = {};
  const hintBtns = {};
  if (!active) {
    el.appendChild(h('div', { class: 'waiting' }, app.me.spectator ? '👀 צופים במשחק. אפשר להצטרף כשחקן מהסרגל למעלה' : '⏳ הצטרפת באמצע סיבוב. מחכים לסיבוב הבא כדי שתוכלו לשחק!'));
  } else {
    el.appendChild(powerBar);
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
            else flushAnswers();
          }
        }
      });
      app.inputs[cat] = input;
      const hintBtn = h('button', { class: 'pw-btn', title: 'רמז', onClick: () => useItem('hint', cat) }, '💡');
      const dblBtn = h('button', { class: 'pw-btn', title: 'כפל נקודות לקטגוריה', onClick: () => useItem('double', cat) }, 'x2');
      hintBtns[cat] = hintBtn;
      dblBtns[cat] = dblBtn;
      const hintBox = h('div', { class: 'hint-line' });
      hintBoxes[cat] = hintBox;
      form.appendChild(h('div', { class: 'field' }, h('div', { class: 'cat' }, h('em', null, categoryEmoji(cat)), cat), h('div', { class: 'grow' }, input, hintBox), h('div', { class: 'pw-col' }, hintBtn, dblBtn)));
    });
    el.appendChild(form);
    el.appendChild(doneSlot);
    el.appendChild(h('div', { class: 'muted small center', style: { margin: '6px 0 14px' } }, 'הסיבוב נגמר כשהטיימר מגיע לאפס או כשכולם מסמנים סיימתי'));
  }
  const refreshInputs = () => {
    for (const cat of st.cats) {
      const input = app.inputs[cat];
      if (!input) continue;
      const v = app.answers[cat] || '';
      input.classList.remove('bad', 'good');
      if (isWord(v)) input.classList.add(firstLetter(v) === st.letter ? 'good' : 'bad');
    }
  };
  const sigs = {};
  const changed = (key, val) => {
    const v = JSON.stringify(val);
    if (sigs[key] === v) return false;
    sigs[key] = v;
    return true;
  };
  const update = () => {
    const s = app.state;
    if (changed('mini', [s.players.map(p => [p.id, p.connected, p.filled, p.name, p.emoji, p.active]), (s.spectators || []).length])) {
      clear(players);
      players.appendChild(miniPlayers());
    }
    if (changed('banner', s.phase)) {
      clear(banner);
      if (s.phase === 'collecting') banner.appendChild(h('div', { class: 'stop-banner' }, '⌛ אוספים תשובות...'));
    }
    if (changed('reroll', [s.rerollOpen, s.rerollVotes, s.players.length])) {
      clear(rerollSlot);
      rerollSlot.appendChild(rerollBox());
    }
    if (changed('done', [s.phase, s.doneIds, s.doneNeed])) {
      clear(doneSlot);
      doneSlot.appendChild(doneBox());
    }
    refreshInputs();
    if (!active) return;
    const inv = app.user.inv;
    if (!changed('power', [inv.hint, inv.double])) return updateCats(s);
    clear(powerBar);
    powerBar.appendChild(h('span', { class: 'inv-chip' }, '💡 ' + inv.hint));
    powerBar.appendChild(h('span', { class: 'inv-chip' }, 'x2 ' + inv.double));
    powerBar.appendChild(h('a', { class: 'muted small', href: '#', onClick: e => e.preventDefault() }, 'לחצו על 💡 או x2 ליד קטגוריה'));
    updateCats(s);
  };
  const updateCats = s => {
    for (const cat of st.cats) {
      const done = app.doubleCat === cat;
      dblBtns[cat].classList.toggle('on', done);
      dblBtns[cat].disabled = s.phase !== 'playing' || (!!app.doubleCat && !done);
      hintBtns[cat].disabled = s.phase !== 'playing' || !!app.hints[cat];
      clear(hintBoxes[cat]);
      if (app.hints[cat]) hintBoxes[cat].appendChild(h('span', null, '💡 ' + app.hints[cat]));
    }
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
      h('div', { class: 'row' }, h('div', { class: 'letter-chip' }, st.letter), h('div', { class: 'grow' }, h('div', { style: { fontWeight: 800 } }, 'בדיקת תשובות'), h('div', { class: 'muted small' }, 'לחצו 👎 על תשובה שלא נראית נכונה')), h('div', { class: 'timer-num js-timer' }, st.remaining === null ? '' : fmtTime(st.remaining)), leaveBtn()),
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
      if (e.status === 'ok' && e.checking) badges.push(h('span', { class: 'badge dup' }, '⏳ בודק באינטרנט'));
      else if (e.status === 'ok' && e.dict) badges.push(h('span', { class: 'badge ok', title: e.via ? 'אומת באינטרנט: ' + e.via : '' }, e.online ? '✓ אומת באינטרנט' : '✓ במילון'));
      if (e.status === 'ok' && dups[fold(e.text)] > 1) badges.push(h('span', { class: 'badge dup' }, 'זהה ל-' + (dups[fold(e.text)] - 1)));
      if (e.status === 'badletter') badges.push(h('span', { class: 'badge bad' }, 'לא מתחיל ב-' + st.letter));
      if (e.autoBad && e.approved) badges.push(h('span', { class: 'badge ok', title: 'המארח אישר את המילה' }, '✅ אושרה ע״י המארח'));
      else if (e.autoBad) badges.push(h('span', { class: 'badge bad', title: 'המילה לא נמצאה במילון או באינטרנט' }, '🚫 לא נמצאה · נפסלה אוטומטית'));
      else if (e.rejected) badges.push(h('span', { class: 'badge bad' }, 'נפסל'));
      if (e.shield) badges.push(h('span', { class: 'badge ok' }, '🛡️ מוגן'));
      if (e.dbl) badges.push(h('span', { class: 'badge dup' }, 'x2'));
      if (isHost() && e.status === 'ok' && e.autoBad) badges.push(h('button', { class: 'dispute approve', title: 'המילה נפסלה אוטומטית. המארח יכול לאשר אותה', onClick: () => app.session.send({ type: 'approve', cat: c.cat, target: e.pid, on: !e.approved }) }, e.approved ? '↩️ בטל אישור' : '✅ אשר בכל זאת'));
      if (mine && active && e.status === 'ok' && !e.autoBad && !e.shield && !app.shieldCat) badges.push(h('button', { class: 'dispute', title: 'הפעלת מגן', onClick: () => useItem('shield', c.cat) }, '🛡️'));
      const canVote = active && e.status === 'ok' && !mine && (!e.autoBad || e.approved);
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
          : h('div', { class: 'waiting grow', style: { margin: 0 } }, app.me.spectator ? '👀 צופים בבדיקה' : 'מחכים לסיבוב הבא'),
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
        const ptsText = d.kind === 'rejected' ? (d.auto ? 'לא במילון' : 'נפסל') : d.kind === 'badletter' ? 'אות שגויה' : d.kind === 'empty' ? '0' : '+' + fmtNum(d.pts);
        return h('td', { class: 'cell k-' + d.kind }, h('div', { class: 'w' }, label), h('span', { class: 'p' }, ptsText + (d.dbl ? ' x2' : '')));
      })
    )
  );
  const totalRow = h('tr', null, h('td', null, 'סה״כ סיבוב'), pids.map(pid => h('td', { style: { fontWeight: 900, fontSize: '1.2rem' } }, fmtNum(r.scores[pid]))));
  el.appendChild(h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'res' }, h('thead', null, head), h('tbody', null, body, totalRow)))));
  const best = Math.max(...pids.map(p => r.scores[p]));
  const winners = pids.filter(p => r.scores[p] === best && best > 0).map(p => playerOf(p)).filter(Boolean);
  if (winners.length) el.appendChild(h('div', { class: 'card center' }, '👑 המנצח/ת בסיבוב: ', h('b', null, winners.map(w => w.emoji + ' ' + w.name).join(' , ')), ' עם ' + best + ' נקודות'));
  const board = h('div', { class: 'board' });
  for (const { p, rank } of rankList(st.players)) {
    const d = r.scores[p.id];
    board.appendChild(h('div', { class: 'item' + (p.id === me ? ' me' : '') }, h('div', { class: 'rank' }, medal(rank)), avatar(p, 'sm'), h('div', { class: 'grow', style: { fontWeight: 700 } }, p.name), d ? h('div', { class: 'delta' }, '+' + fmtNum(d)) : null, h('div', { class: 'score' }, fmtNum(p.score))));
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

function rewardsCard() {
  const st = app.state;
  const r = st.rewards && st.rewards[app.session.selfId];
  if (!r) return null;
  const card = h('div', { class: 'card rewards' }, h('h3', null, '🎁 הפרסים שלך'));
  card.appendChild(h('div', { class: 'rw-row' }, h('div', { class: 'rw big' }, h('b', null, '🪙 +' + fmtNum(r.coins)), h('span', null, 'מטבעות')), h('div', { class: 'rw big' }, h('b', null, '⭐ +' + fmtNum(r.xp)), h('span', null, r.boosted ? 'ניסיון (⚡ בוסט ×2)' : 'ניסיון'))));
  if (r.levelUp) card.appendChild(h('div', { class: 'levelup' }, '🎉 עלית לרמה ' + r.level + '!'));
  if (r.mult < 1) card.appendChild(h('div', { class: 'muted small' }, '🤖 משחק עם בוטים נותן ' + Math.round(r.mult * 100) + '% מהרווח הרגיל. שחקו עם חברים כדי לקבל יותר'));
  if (r.capped) card.appendChild(h('div', { class: 'muted small' }, 'הגעת לתקרת המטבעות היומית ממשחקים'));
  for (const a of r.ach || []) card.appendChild(h('div', { class: 'ach-got' }, a.emoji + ' הישג חדש: ' + a.name + ' (+' + fmtNum(a.reward) + ' 🪙)'));
  for (const q of r.quests || []) card.appendChild(h('div', { class: 'ach-got' }, '📋 משימה הושלמה: ' + q + ' (אספו בלשונית משימות)'));
  return card;
}

function viewFinal() {
  const st = app.state;
  const me = app.session.selfId;
  const ranked = rankList(st.players);
  const top = ranked.filter(x => x.rank <= 3).slice(0, 3);
  const order = [top[1], top[0], top[2]].filter(Boolean);
  const el = h('div', null, topbar('סיום המשחק', true));
  const winnersText = ranked.filter(x => x.rank === 1).map(x => x.p.name).join(' ו');
  el.appendChild(h('div', { class: 'card center' }, h('div', { style: { fontSize: '3rem' } }, '🏆'), h('h2', null, 'המנצח/ת: ' + winnersText), h('div', { class: 'muted' }, 'כל הכבוד לכולם, היה משחק מעולה!')));
  const rc = rewardsCard();
  if (rc) el.appendChild(rc);
  const pod = h('div', { class: 'podium' });
  for (const x of order) {
    const cls = 'p' + x.rank;
    pod.appendChild(h('div', { class: 'spot ' + cls }, x.rank === 1 ? h('div', { class: 'crown' }, '👑') : null, avatar(x.p), h('div', { style: { fontWeight: 800 } }, nameEl(x.p)), h('div', { class: 'block' }, fmtNum(x.p.score))));
  }
  el.appendChild(h('div', { class: 'card' }, pod));
  const rest = ranked.filter(x => x.rank > 3);
  const board = h('div', { class: 'board' });
  for (const { p, rank } of rest) board.appendChild(h('div', { class: 'item' + (p.id === me ? ' me' : '') }, h('div', { class: 'rank' }, rank), avatar(p, 'sm'), h('div', { class: 'grow', style: { fontWeight: 700 } }, nameEl(p)), h('div', { class: 'score' }, fmtNum(p.score))));
  if (rest.length) el.appendChild(h('div', { class: 'card' }, h('h3', null, 'שאר השחקנים'), board));
  const aw = st.awards || {};
  const awards = [];
  const add = (icon, title, a, suffix) => {
    if (!a) return;
    const p = playerOf(a.pid);
    if (!p) return;
    awards.push(h('div', { class: 'award' }, h('div', { class: 'ic' }, icon), h('div', { class: 't' }, title), h('div', null, p.emoji + ' ' + p.name), h('div', { class: 'muted small' }, fmtNum(a.value) + ' ' + suffix)));
  };
  add('🦄', 'הכי יצירתי', aw.creative, 'תשובות ייחודיות');
  add('🎯', 'הכי מדויק', aw.accurate, 'תשובות תקינות');
  add('💥', 'הסיבוב הכי חזק', aw.bestRound, 'נקודות בסיבוב אחד');
  if (awards.length) el.appendChild(h('div', { class: 'card' }, h('h3', null, '🎖️ פרסים'), h('div', { class: 'awards' }, awards)));
  let main;
  if (st.isPublic) {
    main = h(
      'button',
      {
        class: 'btn primary big grow',
        onClick: () => {
          resetRoom();
          app.conn.send({ type: 'quickPlay' });
        }
      },
      '🌍 חיפוש משחק חדש'
    );
  } else if (isHost()) main = h('button', { class: 'btn primary big grow', onClick: () => app.session.send({ type: 'again' }) }, '🔁 משחק חוזר באותו חדר');
  else main = h('div', { class: 'waiting grow', style: { margin: 0 } }, '⏳ ממתינים למארח להתחיל משחק חדש...');
  el.appendChild(h('div', { class: 'sticky-actions' }, h('div', { class: 'inner' }, main, h('button', { class: 'btn big', title: 'חזרה לתפריט', onClick: () => leaveRoom('') }, '🏠'))));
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
  if (st) {
    const left = app.autoLocal ? Math.max(0, Math.ceil((app.autoLocal - Date.now()) / 1000)) : null;
    document.querySelectorAll('.js-auto-box').forEach(el => {
      el.textContent = left !== null ? '🎮 המשחק מתחיל בעוד ' + left + ' שניות' : app.searchLocal ? '🔎 מחפשים שחקנים... ' + fmtTime(Math.max(0, app.searchLocal - Date.now())) : '🔎 מחפשים שחקנים...';
    });
  }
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
  if (st.phaseTotal > 0) {
    const scale = 'scaleX(' + Math.min(1, rem / st.phaseTotal) + ')';
    document.querySelectorAll('.js-bar').forEach(b => {
      b.style.transform = scale;
    });
  }
  if (sec !== app.lastSec) {
    app.lastSec = sec;
    if (st.phase === 'playing' && sec <= 5 && sec > 0) sfx.tick();
    if (st.phase === 'countdown' && sec <= 3 && sec > 0) sfx.tick();
    if (st.phase === 'review' && sec <= 5 && sec > 0) sfx.tickLow();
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
  if (app.me && app.me.spectator) view.el.insertBefore(spectatorBar(), view.el.firstChild);
  root.appendChild(view.el);
  if (view.after) view.after();
  const same = app.lastRouteKey === app.viewKey;
  app.lastRouteKey = app.viewKey;
  window.scrollTo(0, same ? y : 0);
}

function setAnnounce() {
  const el = document.getElementById('announce');
  const t = app.config.announcement || '';
  el.textContent = t ? '📣 ' + t : '';
  el.hidden = !t;
}

function showUpdating(reason) {
  const ov = document.getElementById('update-overlay');
  ov.hidden = false;
  app.updating = reason;
  if (updatePoll) return;
  updatePoll = setInterval(async () => {
    if (app.updating === 'restart' && app.conn.ws && app.conn.ws.readyState === 1) return;
    try {
      const res = await fetch('/api/config', { cache: 'no-store' });
      if (!res.ok) return;
      const cfg = await res.json();
      if (cfg.maintenance && !(app.user && app.user.isOwner)) return;
      location.reload();
    } catch (e) {
      return;
    }
  }, 2000);
}

function hideUpdating() {
  if (app.updating === 'restart') return;
  document.getElementById('update-overlay').hidden = true;
  app.updating = false;
  if (updatePoll) {
    clearInterval(updatePoll);
    updatePoll = null;
  }
}

function applyConfig(cfg) {
  app.config = cfg;
  if (!app.loadedVersion) app.loadedVersion = cfg.version;
  else if (cfg.version !== app.loadedVersion) {
    showUpdating('version');
    setTimeout(() => location.reload(), 1600);
    return;
  }
  setAnnounce();
  if (cfg.maintenance && !(app.user && app.user.isOwner)) showUpdating('maintenance');
  else if (app.updating === 'maintenance') {
    hideUpdating();
    if (!app.user) location.reload();
  }
}

function onMe(me) {
  app.user = me;
  applySkin();
  if (app.session && app.state) {
    if (app.view && app.view.update) app.view.update();
  } else refreshHub();
}

function setupConn() {
  const conn = new Conn();
  app.conn = conn;
  handleHubMessages(conn);
  conn.on('config', m => applyConfig(m.config));
  conn.on('hello', m => {
    app.user = m.me;
    app.shop = m.shop;
    app.freeAvatars = m.freeAvatars;
    applySkin();
    applyConfig(m.config);
    clearTimeout(app.bannerTimer);
    document.getElementById('conn-banner').hidden = true;
    app.rejoined = false;
    if (app.session) {
      setTimeout(() => {
        if (app.session && !app.rejoined) leaveRoom('החדר נסגר בזמן שלא היית מחובר', true);
      }, 3000);
      return;
    }
    const code = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    if (code.length === 4 && !app.autoJoined) {
      app.autoJoined = true;
      if (conn.send({ type: 'joinRoom', code })) showLoader('מצטרפים לחדר', { emoji: '🔑' });
      history.replaceState(null, '', location.pathname);
    }
    if (app.screen !== 'hub') renderHub();
  });
  conn.on('me', m => onMe(m.me));
  conn.on('joined', m => {
    app.rejoined = true;
    if (!app.session || app.session.code !== m.code) {
      resetRoom();
      app.session = makeSession(m.code);
      requestWake();
    }
    document.getElementById('conn-banner').hidden = true;
    flushAnswers();
  });
  conn.on('room', msg => {
    if (msg.m && msg.m.type === 'state') hideLoader();
    if (!app.session || app.session.code !== msg.code) {
      if (msg.m.type !== 'state' || !app.user) return;
      resetRoom();
      app.session = makeSession(msg.code);
      requestWake();
    }
    handleMsg(msg.m);
  });
  conn.on('roomClosed', () => leaveRoom('החדר נסגר על ידי מנהל האתר', true));
  conn.on('err', m => {
    hideLoader(true);
    toast(m.text, 'warn');
  });
  conn.on('close', () => {
    hideLoader(true);
    if (app.updating) return;
    clearTimeout(app.bannerTimer);
    app.bannerTimer = setTimeout(() => {
      if (app.session && !conn.authed && document.visibilityState === 'visible') document.getElementById('conn-banner').hidden = false;
    }, 4000);
  });
  conn.on('authFail', () => {
    hideLoader(true);
    auth.clear();
    resetRoom();
    renderAuth('צריך להתחבר מחדש');
  });
  conn.on('banned', m => {
    auth.clear();
    resetRoom();
    clear(root);
    const until = m && m.until ? 'החסימה עד ' + new Date(m.until).toLocaleString('he-IL') : 'אם זו טעות, פנו למנהל האתר.';
    root.appendChild(h('div', { class: 'big-center' }, h('div', { style: { fontSize: '3rem' } }, '🚫'), h('h2', null, 'החשבון נחסם'), m && m.reason ? h('p', null, 'סיבה: ' + m.reason) : null, h('p', { class: 'muted' }, until)));
  });
  conn.on('notice', m => {
    sfx.click();
    modal('📩 הודעה מהמנהל', h('p', { style: { whiteSpace: 'pre-wrap' } }, m.text));
  });
  conn.on('replaced', () => {
    resetRoom();
    clear(root);
    root.appendChild(h('div', { class: 'big-center' }, h('h2', null, 'החשבון נפתח במקום אחר'), h('p', { class: 'muted' }, 'אפשר להיות מחובר רק מחלון אחד בכל פעם.'), h('button', { class: 'btn primary big', onClick: () => location.reload() }, 'להתחבר כאן')));
  });
  conn.on('updating', () => showUpdating('restart'));
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (app.session) requestWake();
    if (app.conn) app.conn.check();
    if (app.state && app.state.phase === 'playing') flushAnswers();
  } else if (app.state && app.state.phase === 'playing') flushAnswers();
});

async function loadConfig() {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch('/api/config', { cache: 'no-store' });
      if (res.ok) return await res.json();
    } catch (e) {
      if (i === 1) renderLoading('השרת מתעורר, זה יכול לקחת כדקה...');
    }
    await new Promise(r => setTimeout(r, 2500));
  }
}

document.getElementById('owner-link').addEventListener('click', e => {
  e.preventDefault();
  document.getElementById('update-overlay').hidden = true;
  if (!auth.get()) renderAuth();
});

setInterval(tickUI, 100);

window.addEventListener('online', () => app.conn && app.conn.check());
window.addEventListener('pageshow', () => app.conn && app.conn.check());
setInterval(() => {
  if (document.visibilityState === 'visible' && app.conn) app.conn.check();
}, 20000);

function placeFloatTimer() {
  const ft = document.getElementById('float-timer');
  const vv = window.visualViewport;
  if (!ft || !vv) return;
  ft.style.transform = 'translateY(' + Math.round(vv.offsetTop) + 'px)';
}

if (window.visualViewport) {
  window.visualViewport.addEventListener('scroll', placeFloatTimer);
  window.visualViewport.addEventListener('resize', placeFloatTimer);
}

document.addEventListener('focusin', e => {
  if (e.target && e.target.tagName === 'INPUT' && e.target.closest('.field')) {
    document.body.classList.add('typing');
    placeFloatTimer();
  }
});

document.addEventListener('focusout', () => {
  setTimeout(() => {
    const a = document.activeElement;
    if (!(a && a.tagName === 'INPUT' && a.closest('.field'))) document.body.classList.remove('typing');
  }, 120);
});
applyTheme();

(async function boot() {
  startAmbient();
  showSplash();
  renderLoading('טוענים...');
  setupConn();
  const cfg = await loadConfig();
  applyConfig(cfg);
  if (auth.get()) {
    renderLoading('מתחברים...');
    app.conn.start();
  } else renderAuth();
})();

window.__eretz = app;
