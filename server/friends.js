export const MAX_FRIENDS = 100;
export const MAX_INCOMING = 40;
export const MAX_OUTGOING = 25;

export function friendCode(uid) {
  const u = String(uid || '').toUpperCase();
  return u.replace(/(.{4})(?=.)/g, '$1-');
}

export function normCode(v) {
  return String(v || '')
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '')
    .slice(0, 12);
}

export function createFriends(deps) {
  const { usersByUid, store, presence, push } = deps;

  const ensure = u => {
    for (const k of ['friends', 'reqIn', 'reqOut']) if (!Array.isArray(u[k])) u[k] = [];
    return u;
  };

  const prune = u => {
    ensure(u);
    for (const k of ['friends', 'reqIn', 'reqOut']) {
      const next = u[k].filter(id => usersByUid.has(id));
      if (next.length !== u[k].length) {
        u[k] = next;
        store.touch();
      }
    }
  };

  const card = (t, withPresence) => {
    const row = {
      uid: t.uid,
      name: t.name,
      emoji: t.avatar,
      frame: t.equipped.frame,
      fx: t.equipped.fx,
      title: t.equipped.title
    };
    if (withPresence) Object.assign(row, presence(t.uid));
    return row;
  };

  function list(u) {
    prune(u);
    const friends = u.friends.map(id => card(usersByUid.get(id), true));
    friends.sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0) || a.name.localeCompare(b.name, 'he'));
    return {
      code: friendCode(u.uid),
      friends,
      incoming: u.reqIn.map(id => card(usersByUid.get(id), false)),
      outgoing: u.reqOut.map(id => card(usersByUid.get(id), false)),
      max: MAX_FRIENDS
    };
  }

  const link = (a, b) => {
    for (const [x, y] of [[a, b], [b, a]]) {
      x.reqIn = x.reqIn.filter(id => id !== y.uid);
      x.reqOut = x.reqOut.filter(id => id !== y.uid);
      if (!x.friends.includes(y.uid)) x.friends.push(y.uid);
    }
  };

  const done = (u, t, event) => {
    store.touch();
    push(u.uid);
    if (t) push(t.uid, event);
  };

  function request(u, rawCode) {
    ensure(u);
    const code = normCode(rawCode);
    if (code.length !== 12) return { ok: false, text: 'קוד חבר לא תקין. הוא בן 12 תווים' };
    const t = usersByUid.get(code);
    if (!t) return { ok: false, text: 'לא נמצא שחקן עם הקוד הזה' };
    if (t.uid === u.uid) return { ok: false, text: 'זה הקוד שלך 🙂' };
    ensure(t);
    if (u.friends.includes(t.uid)) return { ok: false, text: t.name + ' כבר ברשימת החברים שלך' };
    if (u.reqOut.includes(t.uid)) return { ok: false, text: 'כבר שלחת בקשה ל-' + t.name };
    if (u.reqIn.includes(t.uid)) {
      if (u.friends.length >= MAX_FRIENDS || t.friends.length >= MAX_FRIENDS) return { ok: false, text: 'רשימת החברים מלאה' };
      link(u, t);
      done(u, t, { kind: 'accepted', from: u.name });
      return { ok: true, text: 'אתם חברים עכשיו עם ' + t.name + ' 🎉' };
    }
    if (u.friends.length >= MAX_FRIENDS) return { ok: false, text: 'רשימת החברים מלאה' };
    if (u.reqOut.length >= MAX_OUTGOING) return { ok: false, text: 'יותר מדי בקשות פתוחות. חכו שיענו או בטלו כמה' };
    if (t.reqIn.length >= MAX_INCOMING) return { ok: false, text: 'לשחקן הזה יש יותר מדי בקשות ממתינות' };
    u.reqOut.push(t.uid);
    t.reqIn.push(u.uid);
    done(u, t, { kind: 'request', from: u.name });
    return { ok: true, text: 'הבקשה נשלחה ל-' + t.name };
  }

  function accept(u, uid) {
    ensure(u);
    const t = usersByUid.get(uid);
    if (!t || !u.reqIn.includes(uid)) return { ok: false, text: 'הבקשה כבר לא קיימת' };
    ensure(t);
    if (u.friends.length >= MAX_FRIENDS || t.friends.length >= MAX_FRIENDS) return { ok: false, text: 'רשימת החברים מלאה' };
    link(u, t);
    done(u, t, { kind: 'accepted', from: u.name });
    return { ok: true, text: 'אתם חברים עכשיו עם ' + t.name + ' 🎉' };
  }

  function decline(u, uid) {
    ensure(u);
    const t = usersByUid.get(uid);
    u.reqIn = u.reqIn.filter(id => id !== uid);
    if (t) {
      ensure(t);
      t.reqOut = t.reqOut.filter(id => id !== u.uid);
    }
    done(u, t);
    return { ok: true, text: 'הבקשה נדחתה' };
  }

  function cancel(u, uid) {
    ensure(u);
    const t = usersByUid.get(uid);
    u.reqOut = u.reqOut.filter(id => id !== uid);
    if (t) {
      ensure(t);
      t.reqIn = t.reqIn.filter(id => id !== u.uid);
    }
    done(u, t);
    return { ok: true, text: 'הבקשה בוטלה' };
  }

  function remove(u, uid) {
    ensure(u);
    const t = usersByUid.get(uid);
    u.friends = u.friends.filter(id => id !== uid);
    if (t) {
      ensure(t);
      t.friends = t.friends.filter(id => id !== u.uid);
    }
    done(u, t);
    return { ok: true, text: 'החבר הוסר' };
  }

  const areFriends = (u, uid) => ensure(u).friends.includes(uid) && usersByUid.has(uid) && ensure(usersByUid.get(uid)).friends.includes(u.uid);

  return { list, request, accept, decline, cancel, remove, areFriends, ensure, pendingCount: u => ensure(u).reqIn.length };
}
