import { h, modal, fmtNum } from './util.js';
import { app } from './state.js';
import { avatarEl } from './ui.js';

const FILTERS = [
  ['all', 'הכל'],
  ['online', '🟢 מחוברים'],
  ['banned', '🚫 חסומים'],
  ['new', '🆕 חדשים (שבוע)'],
  ['noGames', 'בלי משחקים'],
  ['rich', '🪙 1,000+']
];

const SORTS = [
  ['seen', 'נראו לאחרונה'],
  ['coins', 'הכי הרבה מטבעות'],
  ['level', 'הכי גבוה ברמה'],
  ['games', 'הכי הרבה משחקים'],
  ['created', 'הצטרפו לאחרונה'],
  ['name', 'שם (א-ת)']
];

const BAN_OPTIONS = [
  [60, 'שעה'],
  [1440, 'יום'],
  [10080, 'שבוע'],
  [43200, '30 יום'],
  [0, 'לצמיתות']
];

const KINDS = [
  ['avatar', 'avatars', '🎭 אווטארים'],
  ['frame', 'frames', '🖼️ מסגרות'],
  ['fx', 'fx', '✨ אפקטי שם'],
  ['title', 'titles', '🏷️ תארים'],
  ['theme', 'themes', '🎨 ערכות נושא']
];

function ago(ms) {
  if (!ms) return '—';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return 'לפני רגע';
  const m = Math.round(s / 60);
  if (m < 60) return 'לפני ' + m + ' דק׳';
  const hr = Math.round(m / 60);
  if (hr < 48) return 'לפני ' + hr + ' שע׳';
  return 'לפני ' + Math.round(hr / 24) + ' ימים';
}

function dateStr(ms) {
  return ms ? new Date(ms).toLocaleString('he-IL') : '—';
}

function btn(label, fn, cls) {
  return h('button', { class: 'btn tiny ' + (cls || ''), onClick: fn }, label);
}

function field(key, props) {
  const o = app.owner;
  const el = h('input', Object.assign({ type: 'text', autocomplete: 'off', value: o.d[key] === undefined ? '' : o.d[key] }, props));
  el.addEventListener('input', () => (o.d[key] = el.value));
  return el;
}

function area(key, props, initial) {
  const o = app.owner;
  const el = h('textarea', Object.assign({ rows: '3' }, props));
  el.value = o.d[key] === undefined ? initial || '' : o.d[key];
  el.addEventListener('input', () => (o.d[key] = el.value));
  return el;
}

function confirmDo(title, text, label, fn) {
  modal(title, h('p', null, text), close => [
    h('button', { class: 'btn', onClick: close }, 'ביטול'),
    h(
      'button',
      {
        class: 'btn accent',
        onClick: () => {
          fn();
          close();
        }
      },
      label
    )
  ]);
}

function section(title, ...children) {
  return h('div', { class: 'card' }, h('h3', null, title), ...children);
}

function actions(...children) {
  return h('div', { class: 'owner-actions' }, ...children.filter(Boolean));
}

function labelOf(kind, it) {
  if (kind === 'avatar' || kind === 'title') return it.id;
  return it.name || it.id;
}

function listView(ctx) {
  const o = app.owner;
  const wrap = h('div', null);
  const q = h('input', { type: 'text', placeholder: 'חיפוש לפי שם או אימייל', value: o.query, autocomplete: 'off' });
  const apply = () => {
    o.query = q.value;
    o.refocus = 'q';
    ctx.send({ type: 'owner', action: 'users', query: o.query, filter: o.filter, sort: o.sort });
  };
  q.addEventListener('keydown', e => {
    if (e.key === 'Enter') apply();
  });
  if (o.refocus === 'q') {
    o.refocus = '';
    setTimeout(() => {
      q.focus();
      q.setSelectionRange(q.value.length, q.value.length);
    }, 0);
  }
  const chips = h('div', { class: 'chips', style: { marginTop: '10px' } });
  for (const [id, label] of FILTERS) {
    chips.appendChild(
      h(
        'button',
        {
          class: 'chip' + (o.filter === id ? ' on' : ''),
          onClick: () => {
            o.filter = id;
            ctx.send({ type: 'owner', action: 'users', query: o.query, filter: o.filter, sort: o.sort });
          }
        },
        label
      )
    );
  }
  const sort = h('select', null, SORTS.map(([id, label]) => h('option', { value: id, selected: o.sort === id }, 'מיון: ' + label)));
  sort.addEventListener('change', () => {
    o.sort = sort.value;
    ctx.send({ type: 'owner', action: 'users', query: o.query, filter: o.filter, sort: o.sort });
  });
  const list = h('div', { class: 'owner-list' });
  if (!o.users.length) list.appendChild(h('div', { class: 'muted center' }, 'לא נמצאו משתמשים'));
  for (const u of o.users) {
    list.appendChild(
      h(
        'div',
        { class: 'owner-row user' + (u.banned ? ' banned' : ''), style: { cursor: 'pointer', flexWrap: 'nowrap' }, onClick: () => ctx.open(u.email) },
        avatarEl({ id: u.email, name: u.name, emoji: u.avatar }, 'sm'),
        h(
          'div',
          { class: 'grow', style: { minWidth: 0 } },
          h('div', null, h('b', null, u.name), u.online ? ' 🟢' : '', u.banned ? ' 🚫' : '', u.isOwner ? ' 👑' : '', u.inRoom ? ' 🏠' : '', u.hasNote ? ' 📝' : ''),
          h('div', { class: 'muted small ltr', style: { textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis' } }, u.email),
          h('div', { class: 'muted small' }, 'רמה ' + u.level + ' · 🪙 ' + fmtNum(u.coins) + ' · ' + fmtNum(u.games) + ' משחקים · ' + fmtNum(u.wins) + ' נצחונות · ' + (u.online ? 'מחובר' : ago(u.lastSeen)))
        ),
        h('span', { class: 'muted', style: { fontSize: '1.4rem' } }, '‹')
      )
    );
  }
  const count = o.usersTotal > o.users.length ? 'מוצגים ' + fmtNum(o.users.length) + ' מתוך ' + fmtNum(o.usersTotal) + ' תוצאות' : fmtNum(o.usersTotal) + ' תוצאות';
  wrap.appendChild(
    section(
      '👥 ניהול משתמשים',
      h('div', { class: 'muted small', style: { marginBottom: '8px' } }, 'לחיצה על משתמש פותחת כרטיס מלא עם שליטה על הכול: מטבעות, רמה, פריטים, חנות, שם, אימייל, סיסמה, חסימה והודעות. סה"כ רשומים: ' + o.usersAll),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, q), btn('חיפוש', apply, 'primary')),
      chips,
      h('div', { style: { height: '10px' } }),
      sort,
      h('div', { class: 'muted small', style: { margin: '10px 0 0' } }, count),
      list
    )
  );
  return wrap;
}

function passModal(ctx, d) {
  const pw = h('input', { type: 'text', placeholder: 'סיסמה חדשה (6 תווים לפחות)', dir: 'ltr', autocomplete: 'off' });
  modal('איפוס סיסמה ל-' + d.name, pw, close => [
    h('button', { class: 'btn', onClick: close }, 'ביטול'),
    h(
      'button',
      {
        class: 'btn primary',
        onClick: () => {
          ctx.send({ type: 'owner', action: 'resetPw', email: d.email, password: pw.value });
          close();
        }
      },
      'איפוס'
    )
  ]);
}

function detailView(ctx) {
  const o = app.owner;
  const d = o.detail;
  const wrap = h('div', null);
  const back = h(
    'button',
    {
      class: 'btn',
      onClick: () => {
        o.sel = '';
        o.detail = null;
        o.d = {};
        ctx.send({ type: 'owner', action: 'users' });
        ctx.rerender();
      }
    },
    '→ חזרה לרשימה'
  );
  if (!d || d.email !== o.sel) {
    wrap.appendChild(h('div', { class: 'card' }, back, h('div', { class: 'muted center', style: { marginTop: '10px' } }, 'טוענים משתמש...')));
    return wrap;
  }
  const act = (action, extra) => ctx.send(Object.assign({ type: 'owner', action, email: d.email }, extra));
  const num = key => {
    const v = String(o.d[key] === undefined ? '' : o.d[key]).trim();
    return v === '' ? null : Number(v);
  };
  const shop = app.shop || { items: [], avatars: [], frames: [], fx: [], titles: [], themes: [] };

  const status = [];
  status.push(d.online ? '🟢 מחובר עכשיו' : '⚪ לא מחובר · נראה ' + ago(d.lastSeen));
  if (d.inRoom) status.push('🏠 בחדר ' + d.inRoom);
  if (d.isOwner) status.push('👑 Owner');
  const banLine = d.banned ? '🚫 חסום ' + (d.banUntil ? 'עד ' + dateStr(d.banUntil) : 'לצמיתות') + (d.banReason ? ' · סיבה: ' + d.banReason : '') : null;
  const levelPct = Math.max(0, Math.min(100, Math.round(((d.xp - d.xpFrom) / Math.max(1, d.xpTo - d.xpFrom)) * 100)));
  wrap.appendChild(
    h(
      'div',
      { class: 'card' },
      h('div', { class: 'row' }, back),
      h(
        'div',
        { class: 'row', style: { marginTop: '12px', alignItems: 'center' } },
        avatarEl({ id: d.email, name: d.name, emoji: d.avatar, frame: d.equipped.frame }, 'lg'),
        h(
          'div',
          { class: 'grow', style: { minWidth: 0 } },
          h('div', { style: { fontWeight: 800, fontSize: '1.25rem' } }, d.name),
          h('div', { class: 'muted small ltr', style: { textAlign: 'right' } }, d.email),
          h('div', { class: 'small', style: { marginTop: '4px' } }, status.join(' · ')),
          banLine ? h('div', { class: 'small', style: { marginTop: '4px', color: 'var(--accent, #e17055)', fontWeight: 700 } }, banLine) : null
        )
      ),
      h(
        'div',
        { class: 'stat-grid' },
        h('div', null, h('b', null, fmtNum(d.coins)), h('span', null, '🪙 מטבעות')),
        h('div', null, h('b', null, d.level), h('span', null, 'רמה (' + levelPct + '% לבאה)')),
        h('div', null, h('b', null, fmtNum(d.xp)), h('span', null, 'ניסיון')),
        h('div', null, h('b', null, fmtNum(d.stats.games)), h('span', null, 'משחקים')),
        h('div', null, h('b', null, fmtNum(d.stats.wins)), h('span', null, 'נצחונות')),
        h('div', null, h('b', null, fmtNum(d.stats.unique)), h('span', null, 'מילים ייחודיות')),
        h('div', null, h('b', null, fmtNum(d.streak)), h('span', null, 'רצף יומי')),
        h('div', null, h('b', null, fmtNum(d.earnedToday)), h('span', null, 'הרוויח היום')),
        h('div', null, h('b', null, fmtNum(d.stats.earned)), h('span', null, 'הרוויח בסך הכול')),
        h('div', null, h('b', null, d.ach.length), h('span', null, 'הישגים'))
      ),
      h('div', { class: 'muted small', style: { marginTop: '10px' } }, 'הצטרף: ' + dateStr(d.created) + ' · נראה לאחרונה: ' + dateStr(d.lastSeen))
    )
  );

  wrap.appendChild(
    section(
      '🪙 מטבעות',
      actions(...[-500, -100, 100, 500, 1000, 5000].map(n => btn((n > 0 ? '+' : '') + n, () => act('give', { amount: n }), n < 0 ? 'accent' : ''))),
      h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'grow' }, field('coins', { placeholder: 'כמות', inputmode: 'numeric', dir: 'ltr' }))),
      actions(
        btn('➕ הוספה', () => {
          const v = num('coins');
          if (v) act('give', { amount: Math.abs(v) });
        }, 'primary'),
        btn('➖ הורדה', () => {
          const v = num('coins');
          if (v) act('give', { amount: -Math.abs(v) });
        }, 'accent'),
        btn('🎯 קביעה ל-', () => {
          const v = num('coins');
          if (v !== null) act('setCoins', { value: v });
        })
      )
    )
  );

  wrap.appendChild(
    section(
      '⭐ רמה וניסיון',
      h('div', { class: 'muted small' }, 'רמה ' + d.level + ' · ' + fmtNum(d.xp) + ' ניסיון (הבאה ב-' + fmtNum(d.xpTo) + ')'),
      actions(...[-500, -100, 100, 500, 2000].map(n => btn((n > 0 ? '+' : '') + n + ' ניסיון', () => act('giveXp', { amount: n }), n < 0 ? 'accent' : ''))),
      h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'grow' }, field('level', { placeholder: 'רמה חדשה (1-200)', inputmode: 'numeric', dir: 'ltr' })), btn('קביעת רמה', () => {
        const v = num('level');
        if (v) act('setLevel', { value: v });
      }, 'primary'))
    )
  );

  const invRows = h('div', { class: 'owner-list' });
  for (const it of shop.items) {
    const cur = it.id === 'xpboost' ? d.boostGames : d.inv[it.id] || 0;
    invRows.appendChild(
      h(
        'div',
        { class: 'owner-row' },
        h('div', { class: 'grow' }, h('b', null, it.emoji + ' ' + it.name), h('div', { class: 'muted small' }, it.id === 'xpboost' ? 'משחקים עם בוסט' : 'ברשותו')),
        h('div', { class: 'owner-actions', style: { margin: 0 } }, btn('−1', () => act('setItem', { item: it.id, value: Math.max(0, cur - 1) })), h('b', { style: { minWidth: '34px', textAlign: 'center' } }, cur), btn('+1', () => act('setItem', { item: it.id, value: cur + 1 })), btn('+5', () => act('setItem', { item: it.id, value: cur + 5 })), btn('0', () => act('setItem', { item: it.id, value: 0 }), 'accent'))
      )
    );
  }
  wrap.appendChild(section('🎒 פריטים (רמזים, כפל, מגן, בוסט)', invRows));

  const shopCard = section('🛍️ פריטי חנות וארון', h('div', { class: 'muted small' }, 'פריט מודגש = ברשותו. לחיצה נותנת או מסירה. אפקט שמוסר מתבטל אוטומטית אם הוא פעיל.'));
  shopCard.appendChild(actions(btn('🎁 לתת הכול', () => act('ownAll'), 'primary'), btn('🧹 להסיר הכול', () => confirmDo('להסיר את כל פריטי החנות?', d.name + ' יאבד את כל האווטארים, המסגרות, האפקטים, התארים והערכות שקנה.', 'הסרה', () => act('ownNone')), 'accent')));
  for (const [kind, key, title] of KINDS) {
    const box = h('div', { class: 'chips' });
    for (const it of shop[key] || []) {
      const on = d.owned[key].includes(it.id);
      const eq = kind === 'avatar' ? d.avatar === it.id : d.equipped[kind] === it.id;
      box.appendChild(h('button', { class: 'chip' + (on ? ' on' : ''), onClick: () => act('setOwned', { kind, id: it.id, on: !on }) }, labelOf(kind, it) + (eq ? ' ✓' : '')));
    }
    shopCard.appendChild(h('div', { class: 'word-group' }, h('div', { class: 'word-title' }, title + ' (' + d.owned[key].length + '/' + (shop[key] || []).length + ')'), box));
  }
  wrap.appendChild(shopCard);

  const nameIn = field('name', { placeholder: d.name, maxlength: '14' });
  const avIn = field('avatar', { placeholder: d.avatar + ' (אימוג׳י)', maxlength: '8' });
  const mailIn = field('email', { placeholder: d.email, dir: 'ltr', maxlength: '120' });
  const streakIn = field('streak', { placeholder: 'רצף יומי: ' + d.streak, inputmode: 'numeric', dir: 'ltr' });
  wrap.appendChild(
    section(
      '✏️ פרטי חשבון',
      h('div', { class: 'row' }, h('div', { class: 'grow' }, nameIn), btn('שינוי שם', () => act('rename', { name: o.d.name || '' }), 'primary')),
      h('div', { style: { height: '8px' } }),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, avIn), btn('שינוי אווטאר', () => act('setAvatar', { value: o.d.avatar || '' }), 'primary')),
      d.isOwner ? null : h('div', { style: { height: '8px' } }),
      d.isOwner ? null : h('div', { class: 'row' }, h('div', { class: 'grow' }, mailIn), btn('שינוי אימייל', () => act('setEmail', { newEmail: o.d.email || '' }), 'primary')),
      h('div', { style: { height: '8px' } }),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, streakIn), btn('קביעת רצף', () => {
        const v = num('streak');
        if (v !== null) act('setStreak', { value: v });
      }, 'primary')),
      actions(btn('🔑 איפוס סיסמה', () => passModal(ctx, d)), btn('🎁 לאפשר בונוס יומי מחדש', () => act('resetDaily')))
    )
  );

  const noteBox = area('note', { placeholder: 'הערה פרטית שרק את/ה רואה', maxlength: '300' }, d.note);
  wrap.appendChild(section('📝 הערה פרטית', noteBox, actions(btn('שמירת הערה', () => act('note', { text: o.d.note === undefined ? d.note : o.d.note }), 'primary'))));

  const msgBox = area('msg', { placeholder: d.online ? 'הודעה שתקפוץ למשתמש על המסך' : 'המשתמש לא מחובר כרגע, אי אפשר לשלוח הודעה', maxlength: '300' });
  const banSel = h('select', null, BAN_OPTIONS.map(([v, l]) => h('option', { value: String(v), selected: String(o.d.banMin === undefined ? 1440 : o.d.banMin) === String(v) }, 'משך החסימה: ' + l)));
  banSel.addEventListener('change', () => (o.d.banMin = banSel.value));
  const control = section('🚦 בקרה');
  control.appendChild(h('div', { class: 'word-title' }, '📩 הודעה פרטית'));
  control.appendChild(msgBox);
  control.appendChild(actions(btn('שליחה', () => act('notify', { text: o.d.msg || '' }), 'primary')));
  control.appendChild(h('div', { class: 'word-title', style: { marginTop: '12px' } }, 'ניתוק והוצאה'));
  control.appendChild(
    actions(
      d.inRoom ? btn('🚪 להוציא מהחדר ' + d.inRoom, () => act('kickRoom')) : null,
      d.isOwner ? null : btn('🔌 ניתוק וחיבור מחדש', () => confirmDo('לנתק את ' + d.name + '?', 'יידרש להתחבר מחדש עם הסיסמה.', 'ניתוק', () => act('logout'))),
      !d.inRoom && d.isOwner ? h('span', { class: 'muted small' }, 'אין פעולות זמינות') : null
    )
  );
  if (!d.isOwner) {
    control.appendChild(h('div', { class: 'word-title', style: { marginTop: '12px' } }, 'חסימה'));
    if (d.banned) control.appendChild(actions(btn('✅ שחרור חסימה', () => act('unban'), 'primary')));
    else {
      control.appendChild(field('reason', { placeholder: 'סיבה (לא חובה, תוצג למשתמש)', maxlength: '120' }));
      control.appendChild(h('div', { style: { height: '8px' } }));
      control.appendChild(banSel);
      control.appendChild(
        actions(
          btn('🚫 חסימה', () => {
            const min = o.d.banMin === undefined ? 1440 : Number(o.d.banMin);
            act('ban', { reason: o.d.reason || '', minutes: min });
          }, 'accent')
        )
      );
    }
  }
  wrap.appendChild(control);

  if (!d.isOwner) {
    wrap.appendChild(
      section(
        '⚠️ אזור מסוכן',
        actions(
          btn('📊 איפוס סטטיסטיקות והישגים', () => confirmDo('לאפס סטטיסטיקות?', 'המשחקים, הנצחונות וההישגים של ' + d.name + ' יימחקו. המטבעות והפריטים נשארים.', 'איפוס', () => act('resetStats')), 'accent'),
          btn('♻️ איפוס החשבון להתחלה', () => confirmDo('לאפס את החשבון?', 'הכול יחזור למצב של חשבון חדש (מטבעות, ניסיון, פריטים, סטטיסטיקות). האימייל והסיסמה נשארים.', 'איפוס', () => act('resetAccount')), 'accent'),
          btn('🗑️ מחיקת המשתמש', () => confirmDo('למחוק את ' + d.name + '?', 'החשבון וכל ההתקדמות יימחקו לצמיתות.', 'מחיקה', () => act('delete')), 'accent')
        )
      )
    );
  }
  return wrap;
}

export function usersCard(ctx) {
  return app.owner.sel ? detailView(ctx) : listView(ctx);
}

export function bulkCard(ctx) {
  const o = app.owner;
  const amount = () => {
    const v = Number(String(o.d.bulk === undefined ? '' : o.d.bulk).trim());
    return Number.isFinite(v) && v ? Math.round(v) : 0;
  };
  const go = scope => {
    const v = amount();
    if (!v) return;
    confirmDo((v > 0 ? 'לתת ' : 'להוריד ') + Math.abs(v) + ' מטבעות?', scope === 'online' ? 'לכל המשתמשים המחוברים עכשיו (חסומים לא נכללים).' : 'לכל המשתמשים הרשומים (חסומים לא נכללים).', 'אישור', () => ctx.send({ type: 'owner', action: 'bulkGive', amount: v, scope }));
  };
  return section('🎁 מתנה לכולם', h('div', { class: 'row' }, h('div', { class: 'grow' }, field('bulk', { placeholder: 'כמות מטבעות (שלילי להורדה)', inputmode: 'numeric', dir: 'ltr' }))), actions(btn('למחוברים עכשיו', () => go('online'), 'primary'), btn('לכל המשתמשים', () => go('all'))));
}

export function logCard(ctx) {
  const o = app.owner;
  const box = h('div', { class: 'owner-list' });
  if (o.log) {
    if (!o.log.length) box.appendChild(h('div', { class: 'muted' }, 'עדיין אין פעולות ביומן'));
    for (const e of o.log.slice(0, 40)) box.appendChild(h('div', { class: 'owner-row' }, h('div', { class: 'grow' }, h('div', { class: 'small' }, e.text), h('div', { class: 'muted small' }, dateStr(e.t)))));
  }
  return section('📜 יומן פעולות', h('div', { class: 'muted small' }, 'כל פעולה שעשית על משתמשים נשמרת כאן (150 אחרונות).'), actions(btn(o.log ? '🔄 רענון יומן' : 'הצגת יומן', () => ctx.send({ type: 'owner', action: 'log' }), 'primary')), box);
}
