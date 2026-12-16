export const OWNER_EMAIL = 'almogshemesh11@gmail.com';
export const START_COINS = 100;
export const DAILY_CAP = 600;

export const SHOP = {
  items: [
    { id: 'hint', name: 'רמז', emoji: '💡', price: 25, desc: 'חושף את תחילת המילה הנכונה בקטגוריה (עד 3 בסיבוב)' },
    { id: 'double', name: 'כפל נקודות', emoji: '✖️', price: 60, desc: 'מכפיל את הנקודות בקטגוריה אחת בסיבוב' },
    { id: 'shield', name: 'מגן', emoji: '🛡️', price: 45, desc: 'מגן על תשובה אחת מדחייה בבדיקה' },
    { id: 'xpboost', name: 'בוסט ניסיון', emoji: '⚡', price: 120, desc: 'כפל ניסיון ב-3 המשחקים הבאים', games: 3 }
  ],
  avatars: [
    { id: '🐉', price: 150, level: 1 },
    { id: '👑', price: 400, level: 3 },
    { id: '🦁', price: 120, level: 1 },
    { id: '🧙', price: 250, level: 2 },
    { id: '🥷', price: 300, level: 3 },
    { id: '👽', price: 200, level: 2 },
    { id: '🦄', price: 180, level: 1 },
    { id: '🔥', price: 350, level: 4 },
    { id: '💎', price: 900, level: 8 },
    { id: '🚀', price: 220, level: 2 },
    { id: '🧠', price: 500, level: 5 },
    { id: '🏆', price: 1500, level: 10 }
  ],
  frames: [
    { id: 'frame-bronze', name: 'מסגרת ארד', price: 150, level: 1 },
    { id: 'frame-silver', name: 'מסגרת כסף', price: 300, level: 2 },
    { id: 'frame-gold', name: 'מסגרת זהב', price: 600, level: 4 },
    { id: 'frame-neon', name: 'מסגרת ניאון', price: 900, level: 5 },
    { id: 'frame-fire', name: 'מסגרת אש', price: 1300, level: 8 },
    { id: 'frame-rainbow', name: 'מסגרת קשת', price: 2200, level: 12 }
  ],
  fx: [
    { id: 'fx-glow', name: 'שם זוהר', price: 200, level: 1 },
    { id: 'fx-gold', name: 'שם זהב', price: 500, level: 3 },
    { id: 'fx-rainbow', name: 'שם קשת', price: 900, level: 6 },
    { id: 'fx-fire', name: 'שם בוער', price: 1500, level: 10 }
  ],
  titles: [
    { id: 'חובב מילים', price: 100, level: 1 },
    { id: 'מלך הערים', price: 250, level: 2 },
    { id: 'אלוף הכיתה', price: 400, level: 3 },
    { id: 'מומחה', price: 700, level: 5 },
    { id: 'אגדה', price: 1500, level: 10 },
    { id: 'הבוס של ארץ עיר', price: 3000, level: 15 }
  ],
  themes: [
    { id: 'ocean', name: 'ים', price: 250, level: 1 },
    { id: 'sunset', name: 'שקיעה', price: 250, level: 1 },
    { id: 'forest', name: 'יער', price: 300, level: 2 },
    { id: 'night', name: 'לילה סגול', price: 400, level: 3 }
  ]
};

export const FREE_AVATARS = ['🙂', '😎', '🤓', '🥳', '🦊', '🐼', '🐯', '🐸', '🐙', '⚽', '🎸', '🍕'];

const KINDS = { avatar: 'avatars', frame: 'frames', fx: 'fx', title: 'titles', theme: 'themes' };

export const QUEST_POOL = [
  { id: 'q_play', text: 'שחק 2 משחקים', goal: 2, metric: 'games', reward: 40 },
  { id: 'q_win', text: 'נצח במשחק', goal: 1, metric: 'wins', reward: 60 },
  { id: 'q_unique', text: 'כתוב 10 מילים ייחודיות', goal: 10, metric: 'unique', reward: 50 },
  { id: 'q_score', text: 'צבור 150 נקודות', goal: 150, metric: 'score', reward: 50 },
  { id: 'q_friends', text: 'שחק משחק עם חברים', goal: 1, metric: 'friends', reward: 45 },
  { id: 'q_public', text: 'שחק משחק מהיר עם אנשים מהעולם', goal: 1, metric: 'public', reward: 45 },
  { id: 'q_valid', text: 'כתוב 25 מילים תקינות', goal: 25, metric: 'valid', reward: 50 },
  { id: 'q_bots', text: 'שחק נגד בוטים', goal: 1, metric: 'bots', reward: 30 }
];

export const ACHIEVEMENTS = [
  { id: 'a_first', name: 'צעד ראשון', emoji: '🎮', desc: 'שחק משחק ראשון', reward: 30, test: s => s.games >= 1 },
  { id: 'a_g10', name: 'שחקן קבוע', emoji: '🎯', desc: 'שחק 10 משחקים', reward: 60, test: s => s.games >= 10 },
  { id: 'a_g50', name: 'מכור', emoji: '🔥', desc: 'שחק 50 משחקים', reward: 200, test: s => s.games >= 50 },
  { id: 'a_g200', name: 'וטרן', emoji: '🏅', desc: 'שחק 200 משחקים', reward: 600, test: s => s.games >= 200 },
  { id: 'a_w1', name: 'ניצחון ראשון', emoji: '🥇', desc: 'נצח משחק', reward: 40, test: s => s.wins >= 1 },
  { id: 'a_w10', name: 'מנצח סדרתי', emoji: '👑', desc: 'נצח 10 משחקים', reward: 150, test: s => s.wins >= 10 },
  { id: 'a_w50', name: 'שליט', emoji: '🏆', desc: 'נצח 50 משחקים', reward: 500, test: s => s.wins >= 50 },
  { id: 'a_u50', name: 'יצירתי', emoji: '💡', desc: 'כתוב 50 מילים ייחודיות', reward: 80, test: s => s.unique >= 50 },
  { id: 'a_u250', name: 'מקורי', emoji: '🧩', desc: 'כתוב 250 מילים ייחודיות', reward: 250, test: s => s.unique >= 250 },
  { id: 'a_u1000', name: 'גאון מילים', emoji: '🧠', desc: 'כתוב 1000 מילים ייחודיות', reward: 800, test: s => s.unique >= 1000 },
  { id: 'a_best70', name: 'סיבוב מושלם', emoji: '💯', desc: 'צבור 70 נקודות בסיבוב אחד', reward: 100, test: s => s.bestRound >= 70 },
  { id: 'a_friends10', name: 'חברותי', emoji: '🤝', desc: 'שחק 10 משחקים עם חברים', reward: 100, test: s => s.friendsGames >= 10 },
  { id: 'a_public10', name: 'אזרח העולם', emoji: '🌍', desc: 'שחק 10 משחקים מהירים', reward: 100, test: s => s.publicGames >= 10 },
  { id: 'a_bots5', name: 'מאמן בוטים', emoji: '🤖', desc: 'נצח 5 משחקים נגד בוטים', reward: 80, test: s => s.botWins >= 5 },
  { id: 'a_rich', name: 'עשיר', emoji: '💰', desc: 'הרווח 2000 מטבעות בסך הכל', reward: 150, test: s => s.earned >= 2000 },
  { id: 'a_streak7', name: 'נאמן', emoji: '📅', desc: 'התחבר 7 ימים ברצף', reward: 100, test: (s, u) => u.daily.streak >= 7 },
  { id: 'a_lvl10', name: 'רמה 10', emoji: '⭐', desc: 'הגע לרמה 10', reward: 300, test: (s, u) => levelOf(u.xp) >= 10 }
];

export function levelOf(xp) {
  return 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 60));
}

export function xpForLevel(level) {
  return 60 * (level - 1) * (level - 1);
}

export function todayKey(offsetDays) {
  const d = new Date(Date.now() + (offsetDays || 0) * 86400000);
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

export function questsFor(date) {
  const rnd = seeded(hashStr(date));
  const pool = QUEST_POOL.slice();
  const out = [];
  while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0].id);
  return out;
}

export function newStats() {
  return { games: 0, wins: 0, unique: 0, valid: 0, bestRound: 0, totalScore: 0, friendsGames: 0, botGames: 0, botWins: 0, publicGames: 0, earned: 0 };
}

export function newUserFields() {
  return {
    coins: START_COINS,
    xp: 0,
    avatar: '🙂',
    equipped: { frame: '', fx: '', title: '', theme: '' },
    owned: { avatars: [], frames: [], fx: [], titles: [], themes: [] },
    inv: { hint: 3, double: 1, shield: 1 },
    boostGames: 0,
    daily: { last: '', streak: 0 },
    earned: { date: '', coins: 0 },
    quests: { date: '', list: [] },
    friends: [],
    reqIn: [],
    reqOut: [],
    ach: [],
    stats: newStats()
  };
}

export function normalizeUser(u) {
  const base = newUserFields();
  for (const k of Object.keys(base)) if (u[k] === undefined) u[k] = base[k];
  for (const k of Object.keys(base.owned)) if (!Array.isArray(u.owned[k])) u.owned[k] = [];
  for (const k of Object.keys(base.stats)) if (typeof u.stats[k] !== 'number') u.stats[k] = 0;
  for (const k of Object.keys(base.inv)) if (typeof u.inv[k] !== 'number') u.inv[k] = 0;
  return u;
}

export function ensureQuests(u) {
  const t = todayKey();
  if (u.quests.date !== t) {
    u.quests = { date: t, list: questsFor(t).map(id => ({ id, progress: 0, claimed: false })) };
    return true;
  }
  return false;
}

export function profileOf(u) {
  return {
    name: u.name,
    emoji: u.avatar,
    level: levelOf(u.xp),
    frame: u.equipped.frame,
    fx: u.equipped.fx,
    title: u.equipped.title
  };
}

export function publicUser(u) {
  ensureQuests(u);
  const level = levelOf(u.xp);
  const t = todayKey();
  return {
    uid: u.uid,
    email: u.email,
    name: u.name,
    isOwner: u.email === OWNER_EMAIL,
    coins: u.coins,
    xp: u.xp,
    level,
    xpFrom: xpForLevel(level),
    xpTo: xpForLevel(level + 1),
    avatar: u.avatar,
    equipped: u.equipped,
    owned: u.owned,
    inv: u.inv,
    boostGames: u.boostGames,
    daily: {
      streak: u.daily.streak,
      canClaim: u.daily.last !== t,
      next: dailyReward(u.daily.last === todayKey(-1) ? u.daily.streak + 1 : 1)
    },
    earnedToday: u.earned.date === t ? u.earned.coins : 0,
    dailyCap: DAILY_CAP,
    quests: u.quests.list.map(q => {
      const def = QUEST_POOL.find(x => x.id === q.id);
      return { id: q.id, text: def.text, goal: def.goal, reward: def.reward, progress: Math.min(def.goal, q.progress), claimed: q.claimed };
    }),
    ach: ACHIEVEMENTS.map(a => ({ id: a.id, name: a.name, emoji: a.emoji, desc: a.desc, reward: a.reward, done: u.ach.includes(a.id) })),
    stats: u.stats
  };
}

export function dailyReward(streak) {
  return 20 + 10 * Math.min(Math.max(streak, 1), 7);
}

export function claimDaily(u) {
  const t = todayKey();
  if (u.daily.last === t) return { ok: false, text: 'כבר לקחת את בונוס היום' };
  u.daily.streak = u.daily.last === todayKey(-1) ? u.daily.streak + 1 : 1;
  u.daily.last = t;
  const coins = dailyReward(u.daily.streak);
  u.coins += coins;
  const ach = checkAchievements(u);
  return { ok: true, coins, streak: u.daily.streak, ach };
}

export function claimQuest(u, id) {
  ensureQuests(u);
  const q = u.quests.list.find(x => x.id === id);
  if (!q) return { ok: false, text: 'משימה לא קיימת' };
  const def = QUEST_POOL.find(x => x.id === id);
  if (q.claimed) return { ok: false, text: 'כבר נאספה' };
  if (q.progress < def.goal) return { ok: false, text: 'המשימה עוד לא הושלמה' };
  q.claimed = true;
  u.coins += def.reward;
  return { ok: true, coins: def.reward };
}

export function checkAchievements(u) {
  const got = [];
  for (const a of ACHIEVEMENTS) {
    if (u.ach.includes(a.id)) continue;
    if (a.test(u.stats, u)) {
      u.ach.push(a.id);
      u.coins += a.reward;
      u.stats.earned += a.reward;
      got.push({ id: a.id, name: a.name, emoji: a.emoji, reward: a.reward });
    }
  }
  return got;
}

function findOffer(kind, id) {
  const list = SHOP[KINDS[kind]];
  if (!list) return null;
  return list.find(x => x.id === id) || null;
}

export function buy(u, kind, id) {
  if (kind === 'item') {
    const offer = SHOP.items.find(x => x.id === id);
    if (!offer) return { ok: false, text: 'פריט לא קיים' };
    if (u.coins < offer.price) return { ok: false, text: 'אין מספיק מטבעות' };
    if (offer.id === 'xpboost') {
      if (u.boostGames >= 9) return { ok: false, text: 'כבר יש לך מספיק בוסטים' };
      u.boostGames += offer.games;
    } else {
      if (u.inv[offer.id] >= 20) return { ok: false, text: 'אי אפשר להחזיק יותר מ-20' };
      u.inv[offer.id] += 1;
    }
    u.coins -= offer.price;
    return { ok: true, text: 'נקנה: ' + offer.name };
  }
  const offer = findOffer(kind, id);
  if (!offer) return { ok: false, text: 'פריט לא קיים' };
  const owned = u.owned[KINDS[kind]];
  if (owned.includes(id)) return { ok: false, text: 'כבר בבעלותך' };
  if (levelOf(u.xp) < offer.level) return { ok: false, text: 'נדרשת רמה ' + offer.level };
  if (u.coins < offer.price) return { ok: false, text: 'אין מספיק מטבעות' };
  u.coins -= offer.price;
  owned.push(id);
  return { ok: true, text: 'נקנה בהצלחה' };
}

export function equip(u, kind, id) {
  if (kind === 'avatar') {
    if (!FREE_AVATARS.includes(id) && !u.owned.avatars.includes(id)) return { ok: false, text: 'האווטאר לא בבעלותך' };
    u.avatar = id;
    return { ok: true };
  }
  if (!KINDS[kind]) return { ok: false, text: 'סוג לא מוכר' };
  if (id === '') {
    u.equipped[kind] = '';
    return { ok: true };
  }
  if (!u.owned[KINDS[kind]].includes(id)) return { ok: false, text: 'הפריט לא בבעלותך' };
  u.equipped[kind] = id;
  return { ok: true };
}

export function consumeItem(u, item) {
  if (!['hint', 'double', 'shield'].includes(item)) return false;
  if (u.inv[item] < 1) return false;
  u.inv[item] -= 1;
  return true;
}

export function applyGameEnd(u, row, info) {
  ensureQuests(u);
  const t = todayKey();
  if (u.earned.date !== t) u.earned = { date: t, coins: 0 };
  const scale = Math.min(1, info.rounds / 3);
  const mult = info.hasBots ? 0.4 : 1;
  const raw = row.score / 4 + (10 + (row.winner ? 25 : 0) + (row.rank === 2 ? 10 : 0)) * scale;
  let coins = Math.round(raw * mult);
  const room = Math.max(0, DAILY_CAP - u.earned.coins);
  const capped = coins > room;
  coins = Math.min(coins, room);
  let xp = Math.round((15 + row.score / 2 + (row.winner ? 30 : 0)) * scale * (info.hasBots ? 0.6 : 1));
  const boosted = u.boostGames > 0;
  if (boosted) {
    xp *= 2;
    u.boostGames -= 1;
  }
  const before = levelOf(u.xp);
  u.xp += xp;
  u.coins += coins;
  u.earned.coins += coins;
  const s = u.stats;
  s.games += 1;
  s.totalScore += row.score;
  s.unique += row.unique;
  s.valid += row.valid;
  s.earned += coins;
  if (row.best > s.bestRound) s.bestRound = row.best;
  if (row.winner) s.wins += 1;
  if (info.isPublic) s.publicGames += 1;
  else if (info.hasBots) {
    s.botGames += 1;
    if (row.winner) s.botWins += 1;
  } else s.friendsGames += 1;
  const metrics = {
    games: 1,
    wins: row.winner ? 1 : 0,
    unique: row.unique,
    score: row.score,
    valid: row.valid,
    friends: !info.isPublic && !info.hasBots ? 1 : 0,
    public: info.isPublic ? 1 : 0,
    bots: info.hasBots ? 1 : 0
  };
  const doneQuests = [];
  for (const q of u.quests.list) {
    const def = QUEST_POOL.find(x => x.id === q.id);
    const was = q.progress >= def.goal;
    q.progress += metrics[def.metric] || 0;
    if (!was && q.progress >= def.goal) doneQuests.push(def.text);
  }
  const ach = checkAchievements(u);
  const after = levelOf(u.xp);
  return { coins, xp, boosted, capped, mult, level: after, levelUp: after > before, ach, quests: doneQuests };
}
