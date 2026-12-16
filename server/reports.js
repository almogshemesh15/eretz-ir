import { fold } from '../public/js/words.js';

export const KINDS = ['bug', 'suggest', 'word', 'player', 'other'];
export const STATUSES = ['new', 'open', 'done', 'dismissed'];

const LIMITS = {
  cooldown: 45000,
  perHour: 3,
  perDay: 8,
  openMax: 5,
  min: 10,
  max: 600,
  reply: 300,
  store: 400,
  mergeWindow: 3 * 24 * 3600 * 1000,
  similar: 0.8
};

function tokens(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[֑-ׇ]/g, '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter(w => w.length > 1)
  );
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function cleanText(text, max) {
  return String(text || '')
    .replace(/[‎‏‪-‮]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanCtx(ctx) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  const s = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);
  return { room: s(c.room, 8), phase: s(c.phase, 16), screen: s(c.screen, 16), round: s(c.round, 3), letter: s(c.letter, 2), ver: s(c.ver, 16), ua: s(c.ua, 90) };
}

export function createReports(db) {
  if (!Array.isArray(db.reports)) db.reports = [];
  const all = () => db.reports;

  function trim() {
    while (all().length > LIMITS.store) {
      const idx = all().findIndex(r => r.status === 'done' || r.status === 'dismissed');
      all().splice(idx === -1 ? all().length - 1 : idx, 1);
    }
  }

  function submit(u, input, serverCtx, now) {
    const t = now || Date.now();
    if (u.reportBan) return { ok: false, text: 'שליחת דיווחים מהחשבון הזה כובתה' };
    const kind = KINDS.includes(input && input.kind) ? input.kind : 'other';
    const text = cleanText(input && input.text, LIMITS.max);
    if (text.length < LIMITS.min) return { ok: false, text: 'ספרו לנו קצת יותר (לפחות ' + LIMITS.min + ' תווים)' };
    if (/https?:|www\.|\.(com|co\.il|net|ru|xyz)\b/i.test(text)) return { ok: false, text: 'אי אפשר לשלוח קישורים בדיווח' };
    const toks = tokens(text);
    if (new Set(text.replace(/\s/g, '')).size < 5 || toks.size < 2) return { ok: false, text: 'הדיווח לא נראה ברור. נסו לנסח במשפט' };
    if (!Array.isArray(u.reportLog)) u.reportLog = [];
    u.reportLog = u.reportLog.filter(x => t - x < 24 * 3600 * 1000);
    const last = u.reportLog.length ? Math.max(...u.reportLog) : 0;
    if (t - last < LIMITS.cooldown) return { ok: false, text: 'אפשר לשלוח דיווח נוסף בעוד כמה שניות' };
    if (u.reportLog.filter(x => t - x < 3600 * 1000).length >= LIMITS.perHour) return { ok: false, text: 'שלחתם כמה דיווחים בשעה האחרונה. נסו שוב מאוחר יותר' };
    if (u.reportLog.length >= LIMITS.perDay) return { ok: false, text: 'הגעתם למגבלת הדיווחים להיום' };
    const mine = all().filter(r => r.uid === u.uid);
    if (mine.filter(r => r.status === 'new' || r.status === 'open').length >= LIMITS.openMax) return { ok: false, text: 'יש לכם כבר ' + LIMITS.openMax + ' דיווחים פתוחים. נטפל בהם ואז אפשר לשלוח עוד' };
    if (mine.some(r => t - r.createdAt < 24 * 3600 * 1000 && fold(r.text) === fold(text))) return { ok: false, text: 'כבר שלחתם את הדיווח הזה' };
    const twin = all().find(r => (r.status === 'new' || r.status === 'open') && r.kind === kind && t - r.createdAt < LIMITS.mergeWindow && toks.size >= 3 && jaccard(tokens(r.text), toks) >= LIMITS.similar);
    if (twin) {
      if (twin.uid === u.uid || (twin.also || []).includes(u.uid)) return { ok: false, text: 'כבר דיווחתם על זה' };
      twin.also = (twin.also || []).concat(u.uid);
      twin.updatedAt = t;
      u.reportLog.push(t);
      return { ok: true, merged: true, report: twin, text: 'דיווח דומה כבר קיים, הוספנו אתכם אליו. תודה!' };
    }
    const r = {
      id: Math.random().toString(36).slice(2, 9) + t.toString(36).slice(-3),
      uid: u.uid,
      email: u.email,
      name: u.name,
      kind,
      text,
      status: 'new',
      createdAt: t,
      updatedAt: t,
      reply: '',
      also: [],
      unread: false,
      ctx: cleanCtx(serverCtx)
    };
    all().unshift(r);
    u.reportLog.push(t);
    trim();
    return { ok: true, report: r, text: 'הדיווח נשלח. תודה שעזרתם לשפר! 🙏' };
  }

  function mine(uid) {
    return all()
      .filter(r => r.uid === uid || (r.also || []).includes(uid))
      .slice(0, 15)
      .map(r => ({ id: r.id, kind: r.kind, text: r.uid === uid ? r.text : 'דיווח דומה שהצטרפתם אליו: ' + r.text, status: r.status, reply: r.reply, createdAt: r.createdAt, updatedAt: r.updatedAt, unread: !!r.unread }));
  }

  function unreadFor(uid) {
    return all().filter(r => (r.uid === uid || (r.also || []).includes(uid)) && r.unread).length;
  }

  function markSeen(uid) {
    for (const r of all()) if (r.uid === uid || (r.also || []).includes(uid)) r.unread = false;
  }

  function counts() {
    const c = { new: 0, open: 0, done: 0, dismissed: 0, all: all().length };
    for (const r of all()) c[r.status] += 1;
    return c;
  }

  function list(filter) {
    let rows = all();
    if (STATUSES.includes(filter)) rows = rows.filter(r => r.status === filter);
    return rows.slice(0, 60).map(r => ({ ...r, dup: (r.also || []).length }));
  }

  function find(id) {
    return all().find(r => r.id === id) || null;
  }

  function set(id, patch, now) {
    const r = find(id);
    if (!r) return null;
    const t = now || Date.now();
    const oldStatus = r.status;
    const oldReply = r.reply;
    if (patch && STATUSES.includes(patch.status)) r.status = patch.status;
    if (patch && typeof patch.reply === 'string') r.reply = cleanText(patch.reply, LIMITS.reply);
    r.updatedAt = t;
    if (r.status !== oldStatus || r.reply !== oldReply) r.unread = true;
    return r;
  }

  function remove(id) {
    const i = all().findIndex(r => r.id === id);
    if (i === -1) return false;
    all().splice(i, 1);
    return true;
  }

  function clearClosed() {
    const before = all().length;
    db.reports = all().filter(r => r.status === 'new' || r.status === 'open');
    return before - db.reports.length;
  }

  return { submit, mine, unreadFor, markSeen, counts, list, find, set, remove, clearClosed };
}
