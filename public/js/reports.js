import { h, clear, modal, toast, sfx, fmtNum } from './util.js';
import { app } from './state.js';

export const KIND_INFO = {
  bug: ['🐞', 'תקלה'],
  suggest: ['💡', 'הצעה'],
  word: ['📝', 'מילה נפסלה בטעות'],
  player: ['🚩', 'שחקן מפריע'],
  other: ['💬', 'אחר']
};

export const STATUS_INFO = {
  new: ['🆕', 'חדש'],
  open: ['🔧', 'בטיפול'],
  done: ['✅', 'טופל'],
  dismissed: ['✖', 'נדחה']
};

const fmtDate = ms => new Date(ms).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

app.reportsMine = app.reportsMine || [];
let refreshUI = null;

function send(m) {
  return app.conn.send(m);
}

export function unreadReports() {
  return app.reportsMine.filter(r => r.unread).length;
}

function mineList() {
  const box = h('div', { class: 'rp-mine' });
  const rows = app.reportsMine;
  if (!rows.length) return box;
  box.appendChild(h('div', { class: 'rp-sub' }, 'הדיווחים שלי'));
  for (const r of rows.slice(0, 6)) {
    const st = STATUS_INFO[r.status] || STATUS_INFO.new;
    box.appendChild(
      h(
        'div',
        { class: 'rp-item st-' + r.status + (r.unread ? ' unread' : '') },
        h('div', { class: 'rp-head' }, h('span', null, (KIND_INFO[r.kind] || KIND_INFO.other)[0]), h('span', { class: 'rp-st' }, st[0] + ' ' + st[1]), h('span', { class: 'muted small' }, fmtDate(r.createdAt))),
        h('div', { class: 'rp-text' }, r.text),
        r.reply ? h('div', { class: 'rp-reply' }, '💬 מהמנהל: ' + r.reply) : null
      )
    );
  }
  return box;
}

export function openReport() {
  let kind = 'bug';
  let busy = false;
  const kindBox = h('div', { class: 'chips rp-kinds' });
  const ta = h('textarea', { class: 'rp-ta', rows: '5', maxlength: '600', placeholder: 'מה קרה? אפשר לציין באיזה שלב במשחק, איזו מילה, ומה ציפיתם שיקרה' });
  const count = h('div', { class: 'muted small rp-count' }, '0/600');
  const msg = h('div', { class: 'form-msg', style: { minHeight: '1.2em' } });
  const mineBox = h('div');
  const send_ = h('button', { class: 'btn primary', disabled: true }, 'שליחה');
  const drawKinds = () => {
    clear(kindBox);
    for (const k of Object.keys(KIND_INFO)) {
      kindBox.appendChild(
        h(
          'button',
          {
            class: 'chip' + (k === kind ? ' on' : ''),
            onClick: () => {
              sfx.click();
              kind = k;
              drawKinds();
            }
          },
          KIND_INFO[k][0] + ' ' + KIND_INFO[k][1]
        )
      );
    }
  };
  const validate = () => {
    const n = ta.value.trim().length;
    count.textContent = n + '/600';
    send_.disabled = busy || n < 10;
  };
  ta.addEventListener('input', validate);
  drawKinds();
  const drawMine = () => {
    clear(mineBox);
    mineBox.appendChild(mineList());
  };
  drawMine();
  refreshUI = () => {
    busy = false;
    validate();
    drawMine();
  };
  send_.addEventListener('click', () => {
    if (busy) return;
    msg.textContent = '';
    busy = true;
    validate();
    const ok = send({ type: 'report', kind, text: ta.value, ctx: { screen: app.screen === 'room' || app.state ? (app.state ? app.state.phase : app.screen) : app.screen, ver: (app.config && app.config.version) || '', ua: navigator.userAgent } });
    if (!ok) {
      busy = false;
      validate();
      msg.textContent = 'אין חיבור לשרת. נסו שוב בעוד רגע';
    }
    app.reportDraftClear = () => {
      ta.value = '';
      validate();
    };
    app.reportMsg = text => {
      msg.textContent = text;
    };
  });
  const body = h(
    'div',
    { class: 'rp-body' },
    h('div', { class: 'muted small' }, 'מה סוג הדיווח?'),
    kindBox,
    ta,
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, count, h('span', { class: 'muted small' }, 'נשלחים אוטומטית: שלב במשחק, קוד חדר וגרסה')),
    msg,
    mineBox
  );
  const close = modal('📣 דיווח על תקלה או הצעה', body, close_ => [h('button', { class: 'btn', onClick: close_ }, 'סגירה'), send_]);
  send({ type: 'myReports', seen: true });
  app.reportsMine = app.reportsMine.map(r => ({ ...r, unread: false }));
  return close;
}

export function reportBtn() {
  const n = unreadReports();
  return h('button', { class: 'icon-btn rp-btn', title: 'דיווח על תקלה או הצעה', onClick: openReport }, '🐞', n ? h('span', { class: 'dot' }, n) : null);
}

export function handleReportMessages(conn) {
  conn.on('reportAck', m => {
    app.reportsMine = m.mine || [];
    if (app.reportMsg) app.reportMsg(m.ok ? '' : m.text);
    if (m.ok) {
      sfx.score();
      toast(m.text);
      if (app.reportDraftClear) app.reportDraftClear();
    }
    if (refreshUI) refreshUI();
    if (!m.ok) toast(m.text, 'warn');
  });
  conn.on('myReports', m => {
    app.reportsMine = m.mine || [];
    if (m.updated) toast('📬 יש עדכון על הדיווח שלך');
    else if (m.quiet && unreadReports()) toast('📬 יש תגובה חדשה על הדיווח שלך');
    if (refreshUI && document.querySelector('.rp-body')) refreshUI();
  });
  conn.on('reportPing', m => {
    app.owner.reportsNew = m.count;
    if (m.text && !m.quiet) toast(m.text);
    if (app.screen === 'hub' && app.tab === 'owner' && app.owner.reportsLoaded) app.conn.send({ type: 'owner', action: 'reports', filter: app.owner.reportFilter });
  });
}

export function ownerReportsCard(ctx) {
  const o = app.owner;
  const counts = o.reportCounts || { new: 0, open: 0, done: 0, dismissed: 0, all: 0 };
  const filter = o.reportFilter || 'new';
  const card = h('div', { class: 'card' });
  card.appendChild(h('h3', null, '📬 דיווחים' + (counts.new ? ' · ' + counts.new + ' חדשים' : '')));
  const tabs = h('div', { class: 'chips' });
  for (const f of ['new', 'open', 'done', 'dismissed', 'all']) {
    const label = f === 'all' ? 'הכל' : STATUS_INFO[f][0] + ' ' + STATUS_INFO[f][1];
    tabs.appendChild(
      h(
        'button',
        {
          class: 'chip' + (filter === f ? ' on' : ''),
          onClick: () => {
            o.reportFilter = f;
            o.reports = null;
            ctx.send({ type: 'owner', action: 'reports', filter: f });
            ctx.rerender();
          }
        },
        label + ' (' + fmtNum(counts[f] || 0) + ')'
      )
    );
  }
  card.appendChild(tabs);
  if (!o.reports) {
    o.reportsLoaded = true;
    if (!o.reportAsked) {
      o.reportAsked = true;
      ctx.send({ type: 'owner', action: 'reports', filter });
    }
    card.appendChild(h('div', { class: 'ld-mini' }, h('span', { class: 'ld-spin' }), h('span', null, 'טוענים דיווחים...')));
    return card;
  }
  o.reportAsked = false;
  if (!o.reports.length) card.appendChild(h('div', { class: 'muted center', style: { padding: '14px' } }, 'אין דיווחים כאן 🎉'));
  const act = (r, patch) => ctx.send({ type: 'owner', action: 'reportSet', id: r.id, filter, ...patch });
  for (const r of o.reports) {
    const k = KIND_INFO[r.kind] || KIND_INFO.other;
    const st = STATUS_INFO[r.status] || STATUS_INFO.new;
    const reply = h('input', { type: 'text', maxlength: '300', placeholder: 'תגובה לשחקן (תוצג לו)', value: r.reply || '' });
    const chips = [];
    if (r.ctx && r.ctx.room) chips.push('חדר ' + r.ctx.room);
    if (r.ctx && r.ctx.phase) chips.push('שלב: ' + r.ctx.phase);
    if (r.ctx && r.ctx.letter) chips.push('אות ' + r.ctx.letter);
    if (r.ctx && r.ctx.ver) chips.push('גרסה ' + r.ctx.ver);
    card.appendChild(
      h(
        'div',
        { class: 'rp-item st-' + r.status },
        h('div', { class: 'rp-head' }, h('span', { class: 'rp-kind' }, k[0] + ' ' + k[1]), h('span', { class: 'rp-st' }, st[0] + ' ' + st[1]), r.dup ? h('span', { class: 'badge dup' }, '+' + r.dup + ' דיווחים דומים') : null, h('span', { class: 'muted small', style: { marginInlineStart: 'auto' } }, fmtDate(r.createdAt))),
        h('div', { class: 'rp-text' }, r.text),
        h('div', { class: 'rp-meta muted small' }, h('a', { href: '#', onClick: e => (e.preventDefault(), ctx.open(r.email)) }, r.name), ' · ', h('span', { class: 'ltr' }, r.email), chips.length ? ' · ' + chips.join(' · ') : ''),
        h('div', { class: 'row rp-actions' }, h('div', { class: 'grow' }, reply), h('button', { class: 'btn tiny', onClick: () => act(r, { status: r.status, reply: reply.value }) }, '💬 שמירת תגובה')),
        h(
          'div',
          { class: 'row rp-actions' },
          r.status !== 'open' ? h('button', { class: 'btn tiny', onClick: () => act(r, { status: 'open', reply: reply.value }) }, '🔧 בטיפול') : null,
          r.status !== 'done' ? h('button', { class: 'btn tiny primary', onClick: () => act(r, { status: 'done', reply: reply.value }) }, '✅ טופל') : null,
          r.status !== 'dismissed' ? h('button', { class: 'btn tiny', onClick: () => act(r, { status: 'dismissed', reply: reply.value }) }, '✖ דחייה') : null,
          h('button', { class: 'btn tiny accent', title: 'חסימת שליחת דיווחים מהמשתמש הזה', onClick: () => ctx.send({ type: 'owner', action: 'reportBan', id: r.id, filter }) }, '🚫 חסימת מדווח'),
          h('button', { class: 'btn tiny', onClick: () => ctx.send({ type: 'owner', action: 'reportDelete', id: r.id, filter }) }, '🗑')
        )
      )
    );
  }
  if (counts.done + counts.dismissed > 0) card.appendChild(h('div', { class: 'row', style: { marginTop: '10px' } }, h('button', { class: 'btn tiny', onClick: () => ctx.send({ type: 'owner', action: 'reportsClear', filter }) }, '🧹 ניקוי דיווחים שטופלו או נדחו')));
  return card;
}
