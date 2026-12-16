import { h, clear, sfx, toast, modal, copyText } from './util.js';
import { app } from './state.js';
import { avatarEl, nameEl } from './ui.js';
import { showLoader } from './loader.js';

const PHASE_TEXT = {
  lobby: 'בלובי',
  countdown: 'משחק מתחיל',
  playing: 'באמצע סיבוב',
  collecting: 'באמצע סיבוב',
  review: 'בבדיקת תשובות',
  results: 'בתוצאות',
  final: 'בסיום משחק'
};

let hooks = { refresh: () => {} };
let popTimer = null;

export function friendIds() {
  return app.friends ? app.friends.friends.map(f => f.uid) : [];
}

export function isFriend(uid) {
  return friendIds().includes(uid);
}

export function isPending(uid) {
  return !!app.friends && (app.friends.outgoing.some(f => f.uid === uid) || app.friends.incoming.some(f => f.uid === uid));
}

export function incomingCount() {
  return app.friends ? app.friends.incoming.length : 0;
}

function send(msg) {
  if (!app.conn.send(msg)) toast('אין חיבור לשרת, מנסים להתחבר מחדש...', 'warn');
}

function joinWithLoader(msg, text) {
  if (app.conn.send(msg)) showLoader(text || 'מצטרפים לחדר', { emoji: '🔑' });
  else toast('אין חיבור לשרת, מנסים להתחבר מחדש...', 'warn');
}

function closeInvite() {
  clearTimeout(popTimer);
  const old = document.getElementById('invite-pop');
  if (old) old.remove();
}

function showInvite(m) {
  closeInvite();
  sfx.chat();
  const pop = h(
    'div',
    { class: 'invite-pop', id: 'invite-pop' },
    h('div', { class: 'ip-top' }, avatarEl({ id: m.from.uid, name: m.from.name, emoji: m.from.emoji }, 'sm'), h('div', { class: 'grow' }, h('b', null, m.from.name), h('div', { class: 'muted small' }, 'מזמין/ה אותך לשחק'))),
    h(
      'div',
      { class: 'row', style: { gap: '8px', marginTop: '10px' } },
      h(
        'button',
        {
          class: 'btn primary grow',
          onClick: () => {
            closeInvite();
            joinWithLoader({ type: 'joinRoom', code: m.code }, 'מצטרפים לחדר');
          }
        },
        '🎮 הצטרף'
      ),
      m.canSpectate
        ? h(
            'button',
            {
              class: 'btn grow',
              onClick: () => {
                closeInvite();
                joinWithLoader({ type: 'joinRoom', code: m.code, spectate: true }, 'מצטרפים כצופים');
              }
            },
            '👀 צפה'
          )
        : null,
      h('button', { class: 'btn ghost', onClick: closeInvite }, '✕')
    )
  );
  document.body.appendChild(pop);
  popTimer = setTimeout(closeInvite, 30000);
}

export function handleFriendMessages(conn, h2) {
  hooks = h2 || hooks;
  conn.on('friends', m => {
    app.friends = { code: m.code, friends: m.friends, incoming: m.incoming, outgoing: m.outgoing, max: m.max };
    if (m.event && m.event.kind === 'request') {
      sfx.chat();
      toast('👥 ' + m.event.from + ' שלח/ה לך בקשת חברות');
    } else if (m.event && m.event.kind === 'accepted') {
      sfx.score();
      toast('🎉 ' + m.event.from + ' אישר/ה את בקשת החברות');
    }
    hooks.refresh();
  });
  conn.on('friendResult', m => {
    if (m.ok) {
      sfx.click();
      toast('✅ ' + m.text);
    } else toast(m.text, 'warn');
  });
  conn.on('info', m => toast('✅ ' + m.text));
  conn.on('invite', showInvite);
}

function statusOf(f) {
  if (!f.online) return h('span', { class: 'muted small' }, '⚪ לא מחובר/ת');
  if (!f.room) return h('span', { class: 'small', style: { color: 'var(--ok)' } }, '🟢 מחובר/ת');
  return h('span', { class: 'small', style: { color: 'var(--ok)' } }, (f.room.spectating ? '👀 צופה' : '🎮 בחדר') + ' · ' + (PHASE_TEXT[f.room.phase] || ''));
}

function friendRow(f) {
  const acts = [];
  if (f.online && f.room) {
    acts.push(h('button', { class: 'btn tiny primary', onClick: () => joinWithLoader({ type: 'friendJoin', uid: f.uid }, 'מצטרפים לחבר') }, 'הצטרף'));
    if (f.room.canSpectate) acts.push(h('button', { class: 'btn tiny', title: 'צפייה במשחק', onClick: () => joinWithLoader({ type: 'friendJoin', uid: f.uid, spectate: true }, 'מצטרפים כצופים') }, '👀'));
  }
  acts.push(
    h(
      'button',
      {
        class: 'btn tiny ghost',
        title: 'הסרת חבר',
        onClick: () =>
          modal('להסיר את ' + f.name + '?', h('p', null, 'אתם כבר לא תהיו חברים. אפשר לשלוח בקשה חדשה בכל רגע.'), close => [
            h('button', { class: 'btn', onClick: close }, 'ביטול'),
            h(
              'button',
              {
                class: 'btn accent',
                onClick: () => {
                  close();
                  send({ type: 'friendRemove', uid: f.uid });
                }
              },
              'הסרה'
            )
          ])
      },
      '✕'
    )
  );
  return h('div', { class: 'fr-row' }, avatarEl({ id: f.uid, name: f.name, emoji: f.emoji, frame: f.frame }, 'sm'), h('div', { class: 'grow', style: { minWidth: 0 } }, h('div', { class: 'nm' }, nameEl(f)), statusOf(f)), h('div', { class: 'row', style: { gap: '6px', flexWrap: 'nowrap' } }, acts));
}

export function friendsPanel() {
  const fr = app.friends;
  const wrap = h('div', null);
  if (!fr) {
    wrap.appendChild(h('div', { class: 'card center muted' }, 'טוענים חברים...'));
    send({ type: 'friends' });
    return wrap;
  }
  const input = h('input', {
    type: 'text',
    class: 'ltr',
    maxlength: '20',
    placeholder: 'קוד חבר, למשל A1B2-C3D4-E5F6',
    autocomplete: 'off',
    autocapitalize: 'characters',
    onKeydown: e => {
      if (e.key === 'Enter') add();
    }
  });
  const add = () => {
    const v = input.value.trim();
    if (!v) return;
    send({ type: 'friendRequest', code: v });
    input.value = '';
  };
  wrap.appendChild(
    h(
      'div',
      { class: 'card' },
      h('h3', null, '🔗 הקוד שלך'),
      h('div', { class: 'row' }, h('div', { class: 'friend-code ltr grow' }, fr.code), h('button', { class: 'btn', onClick: async () => ((await copyText(fr.code)) ? toast('הקוד הועתק') : toast('לא הצלחנו להעתיק', 'warn')) }, '📋 העתק')),
      h('div', { class: 'muted small', style: { margin: '8px 0 12px' } }, 'שלחו את הקוד לחבר, או הוסיפו חבר מהקוד שלו'),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, input), h('button', { class: 'btn accent', onClick: add }, '➕ בקשת חברות'))
    )
  );
  if (fr.incoming.length) {
    const box = h('div', { class: 'fr-list' });
    for (const f of fr.incoming) {
      box.appendChild(
        h(
          'div',
          { class: 'fr-row' },
          avatarEl({ id: f.uid, name: f.name, emoji: f.emoji, frame: f.frame }, 'sm'),
          h('div', { class: 'grow nm' }, nameEl(f)),
          h('button', { class: 'btn tiny ok', onClick: () => send({ type: 'friendAccept', uid: f.uid }) }, '✓ אישור'),
          h('button', { class: 'btn tiny ghost', onClick: () => send({ type: 'friendDecline', uid: f.uid }) }, '✕')
        )
      );
    }
    wrap.appendChild(h('div', { class: 'card fr-incoming' }, h('h3', null, '📨 בקשות חברות (' + fr.incoming.length + ')'), box));
  }
  const list = h('div', { class: 'fr-list' });
  if (!fr.friends.length) list.appendChild(h('div', { class: 'empty-note' }, 'עוד אין חברים. שלחו את הקוד שלכם, או לחצו ➕ ליד שחקן בחדר'));
  for (const f of fr.friends) list.appendChild(friendRow(f));
  const online = fr.friends.filter(f => f.online).length;
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '👥 החברים שלי (' + fr.friends.length + ')', online ? h('span', { class: 'muted small', style: { marginInlineStart: 'auto' } }, '🟢 ' + online + ' מחוברים') : null), list));
  if (fr.outgoing.length) {
    const box = h('div', { class: 'fr-list' });
    for (const f of fr.outgoing) {
      box.appendChild(h('div', { class: 'fr-row' }, avatarEl({ id: f.uid, name: f.name, emoji: f.emoji, frame: f.frame }, 'sm'), h('div', { class: 'grow nm' }, nameEl(f), h('div', { class: 'muted small' }, 'ממתין לאישור')), h('button', { class: 'btn tiny ghost', onClick: () => send({ type: 'friendCancel', uid: f.uid }) }, 'ביטול')));
    }
    wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '⏳ בקשות שנשלחו'), box));
  }
  return wrap;
}

export function inviteModal() {
  const fr = app.friends;
  const st = app.state;
  const inRoom = id => !!st && (st.players.some(p => p.id === id) || (st.spectators || []).some(p => p.id === id));
  const list = h('div', { class: 'fr-list' });
  const onlineFriends = fr ? fr.friends.filter(f => f.online && !inRoom(f.uid)) : [];
  if (!fr || !fr.friends.length) list.appendChild(h('div', { class: 'empty-note' }, 'עוד אין לכם חברים. הוסיפו בלשונית "חברים" בתפריט הראשי'));
  else if (!onlineFriends.length) list.appendChild(h('div', { class: 'empty-note' }, 'אין חברים מחוברים כרגע'));
  for (const f of onlineFriends) {
    const btn = h(
      'button',
      {
        class: 'btn tiny primary',
        onClick: () => {
          send({ type: 'friendInvite', uid: f.uid });
          btn.disabled = true;
          btn.textContent = 'נשלח ✓';
        }
      },
      'הזמן'
    );
    list.appendChild(h('div', { class: 'fr-row' }, avatarEl({ id: f.uid, name: f.name, emoji: f.emoji, frame: f.frame }, 'sm'), h('div', { class: 'grow', style: { minWidth: 0 } }, h('div', { class: 'nm' }, nameEl(f)), statusOf(f)), btn));
  }
  modal('👥 הזמנת חברים', list);
}

export function addFriendBtn(p) {
  if (!app.friends || p.bot || p.id === app.user.uid || isFriend(p.id) || isPending(p.id)) return null;
  return h('button', { class: 'kick add-fr', title: 'בקשת חברות', onClick: () => send({ type: 'friendRequest', code: p.id }) }, '➕');
}
