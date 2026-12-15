import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Store, FileBackend, GithubBackend } from './storage.js';
import { hashPassword, verifyPassword, signToken, verifyToken, randomId, RateLimiter } from './auth.js';
import * as eco from './economy.js';
import { Host } from '../public/js/game.js';
import { dictKeyOf } from '../public/js/words.js';
import { createWordbank } from './wordbank.js';
import { createVerifier } from './verify.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(here, '..', 'public');
const PORT = Number(process.env.PORT) || 8080;
const START_TIME = Date.now();
const pkg = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'));
const VERSION = process.env.APP_VERSION || (process.env.RENDER_GIT_COMMIT ? process.env.RENDER_GIT_COMMIT.slice(0, 8) : pkg.version + '-' + START_TIME.toString(36));

const backend = process.env.GITHUB_TOKEN && process.env.DATA_REPO
  ? new GithubBackend({ token: process.env.GITHUB_TOKEN, repo: process.env.DATA_REPO, branch: process.env.DATA_BRANCH || 'main', file: process.env.DATA_FILE || 'db.json', api: process.env.GITHUB_API })
  : new FileBackend(process.env.DATA_PATH || path.join(here, '..', 'data', 'db.json'));
const store = new Store(backend, Number(process.env.SAVE_DELAY) || 8000);
await store.init();

const db = store.data;
if (!db.meta.secret) {
  db.meta.secret = randomId(32);
  store.touch();
}
const SECRET = process.env.TOKEN_SECRET || db.meta.secret;
const OWNER_CODE = process.env.OWNER_CODE || '';
if (!db.meta.announcement) db.meta.announcement = '';
if (db.meta.maintenance === undefined) db.meta.maintenance = false;

const wordbank = createWordbank(db, store);
const verifierOpts = {};
if (process.env.WIKIDATA_API) verifierOpts.wikidataApi = process.env.WIKIDATA_API;
if (process.env.WIKIDATA_SPARQL) verifierOpts.sparql = process.env.WIKIDATA_SPARQL;
const verifier = createVerifier(verifierOpts);
const onlineEnabled = () => process.env.ONLINE_CHECK !== '0' && db.meta.onlineCheck !== false;

const usersByUid = new Map();
for (const u of Object.values(db.users)) {
  eco.normalizeUser(u);
  usersByUid.set(u.uid, u);
}

const loginLimit = new RateLimiter(8, 10 * 60 * 1000);
const registerLimit = new RateLimiter(6, 60 * 60 * 1000);
setInterval(() => {
  loginLimit.sweep();
  registerLimit.sweep();
}, 600000).unref();

const sessions = new Map();
const rooms = new Map();
const roomOf = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function json(res, code, body) {
  const text = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 20000) {
        reject(new Error('big'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'x';
}

function cleanEmail(v) {
  return String(v || '').trim().toLowerCase().slice(0, 120);
}

function validEmail(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
}

function cleanDisplayName(v) {
  return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 14);
}

function configPayload() {
  return { version: VERSION, maintenance: !!db.meta.maintenance, announcement: db.meta.announcement || '' };
}

function issueToken(u) {
  return signToken({ uid: u.uid, pv: u.pv || 0, exp: Date.now() + 90 * 86400000 }, SECRET);
}

function userFromToken(token) {
  const p = verifyToken(token, SECRET);
  if (!p) return null;
  const u = usersByUid.get(p.uid);
  if (!u || (u.pv || 0) !== p.pv) return null;
  return u;
}

async function handleRegister(body, ip) {
  if (!registerLimit.take(ip)) return { code: 429, error: 'יותר מדי הרשמות, נסו שוב מאוחר יותר' };
  const email = cleanEmail(body.email);
  const name = cleanDisplayName(body.name);
  const password = String(body.password || '');
  if (!validEmail(email)) return { code: 400, error: 'כתובת אימייל לא תקינה' };
  if (name.length < 2) return { code: 400, error: 'השם חייב להכיל לפחות 2 תווים' };
  if (password.length < 6 || password.length > 100) return { code: 400, error: 'הסיסמה חייבת להכיל לפחות 6 תווים' };
  if (db.users[email]) return { code: 409, error: 'האימייל הזה כבר רשום' };
  if (email === eco.OWNER_EMAIL) {
    if (!OWNER_CODE || String(body.ownerCode || '') !== OWNER_CODE) return { code: 403, error: 'לאימייל הזה נדרש קוד Owner', needOwnerCode: true };
  }
  const u = eco.normalizeUser({ uid: randomId(6), email, name, hash: await hashPassword(password), pv: 0, created: Date.now(), lastSeen: Date.now(), banned: false });
  db.users[email] = u;
  usersByUid.set(u.uid, u);
  store.touch();
  return { code: 200, token: issueToken(u) };
}

async function handleLogin(body, ip) {
  const email = cleanEmail(body.email);
  const key = ip + '|' + email;
  if (!loginLimit.take(key)) return { code: 429, error: 'יותר מדי ניסיונות, נסו שוב בעוד כמה דקות' };
  const u = db.users[email];
  const ok = u && (await verifyPassword(String(body.password || ''), u.hash));
  if (!ok) return { code: 401, error: 'אימייל או סיסמה שגויים' };
  if (u.banned) return { code: 403, error: 'החשבון נחסם' };
  loginLimit.clear(key);
  return { code: 200, token: issueToken(u) };
}

function serveStatic(req, res) {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end();
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      const index = path.join(PUBLIC_DIR, 'index.html');
      return fs.readFile(index, (e2, data) => {
        if (e2) {
          res.writeHead(404);
          return res.end('not found');
        }
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
        res.end(data);
      });
    }
    const etag = '"' + st.size + '-' + Math.floor(st.mtimeMs) + '"';
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304);
      return res.end();
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      ETag: etag,
      'X-Content-Type-Options': 'nosniff'
    });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/healthz') return json(res, 200, { ok: true });
    if (url.pathname === '/api/config') return json(res, 200, configPayload());
    if (url.pathname === '/api/register' && req.method === 'POST') {
      const out = await handleRegister(await readBody(req), clientIp(req));
      return json(res, out.code, out);
    }
    if (url.pathname === '/api/login' && req.method === 'POST') {
      const out = await handleLogin(await readBody(req), clientIp(req));
      return json(res, out.code, out);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
    }
    serveStatic(req, res);
  } catch (e) {
    json(res, 400, { error: 'בקשה לא תקינה' });
  }
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 20000 });

function sendWs(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function sendUser(uid, msg) {
  const s = sessions.get(uid);
  if (s) sendWs(s.ws, msg);
}

function pushMe(u) {
  sendUser(u.uid, { type: 'me', me: eco.publicUser(u) });
}

function genCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let i = 0; i < 200; i++) {
    let c = '';
    for (let k = 0; k < 4; k++) c += letters[Math.floor(Math.random() * letters.length)];
    if (!rooms.has(c)) return c;
  }
  return randomId(3).toUpperCase();
}

function createRoom(isPublic) {
  const code = genCode();
  const room = { code, members: new Set(), emptySince: null, host: null };
  const emit = (pid, msg) => {
    if (msg.type === 'kicked') {
      sendUser(pid, { type: 'room', code, m: msg });
      roomOf.delete(pid);
      room.members.delete(pid);
      return;
    }
    const payload = JSON.stringify({ type: 'room', code, m: msg });
    if (pid) {
      const s = sessions.get(pid);
      if (s && s.ws.readyState === 1) s.ws.send(payload);
      return;
    }
    for (const uid of room.members) {
      const s = sessions.get(uid);
      if (s && s.ws.readyState === 1) s.ws.send(payload);
    }
  };
  const hooks = {
    consume: (pid, item) => {
      const u = usersByUid.get(pid);
      if (!u) return false;
      const ok = eco.consumeItem(u, item);
      if (ok) {
        store.touch();
        pushMe(u);
      }
      return ok;
    },
    onFinish: info => {
      const out = {};
      for (const row of info.players) {
        const u = usersByUid.get(row.id);
        if (!u) continue;
        out[row.id] = eco.applyGameEnd(u, row, info);
        pushMe(u);
      }
      store.touch();
      return out;
    },
    verify: async (category, text) => {
      if (!onlineEnabled()) return null;
      const key = dictKeyOf(category);
      if (!key) return null;
      const r = await verifier.check(key, text);
      if (r && r.ok === true) wordbank.learn(key, text);
      return r;
    }
  };
  room.host = new Host(code, emit, hooks, { isPublic, allowForceEnd: process.env.ALLOW_FORCE_END === '1' });
  rooms.set(code, room);
  return room;
}

function destroyRoom(room) {
  room.host.destroy();
  rooms.delete(room.code);
  for (const uid of room.members) roomOf.delete(uid);
}

function leaveCurrent(uid) {
  const code = roomOf.get(uid);
  if (!code) return;
  roomOf.delete(uid);
  const room = rooms.get(code);
  if (!room) return;
  room.members.delete(uid);
  room.host.leave(uid);
  if (room.host.phase !== 'lobby' && room.host.phase !== 'final') room.host.removePlayer(uid);
  if (!room.host.humanIds().length) destroyRoom(room);
}

function joinRoom(u, room) {
  const res = room.host.addPlayer(u.uid, eco.profileOf(u));
  if (!res.ok) return res;
  room.members.add(u.uid);
  room.emptySince = null;
  roomOf.set(u.uid, room.code);
  sendUser(u.uid, { type: 'joined', code: room.code });
  room.host.broadcast();
  return res;
}

function findPublicRoom() {
  for (const room of rooms.values()) {
    const h = room.host;
    if (!h.isPublic || h.phase !== 'lobby') continue;
    if (h.order.length >= 12) continue;
    if (h.autoStartAt && h.autoStartAt - Date.now() < 4000) continue;
    return room;
  }
  return null;
}

function err(uid, text) {
  sendUser(uid, { type: 'err', text });
}

function leaderboard(kind) {
  const list = Object.values(db.users).filter(u => !u.banned && u.stats.games > 0);
  const key = kind === 'wins' ? u => u.stats.wins : kind === 'coins' ? u => u.stats.earned : u => u.xp;
  list.sort((a, b) => key(b) - key(a));
  return list.slice(0, 20).map(u => ({
    name: u.name,
    emoji: u.avatar,
    level: eco.levelOf(u.xp),
    frame: u.equipped.frame,
    fx: u.equipped.fx,
    title: u.equipped.title,
    value: key(u),
    games: u.stats.games,
    wins: u.stats.wins,
    me: false,
    uid: u.uid
  }));
}

function ownerStats() {
  const users = Object.values(db.users);
  let online = 0;
  for (const s of sessions.values()) if (s.ws.readyState === 1) online += 1;
  return {
    users: users.length,
    online,
    rooms: rooms.size,
    games: users.reduce((a, u) => a + u.stats.games, 0),
    coins: users.reduce((a, u) => a + u.coins, 0),
    banned: users.filter(u => u.banned).length,
    saved: store.lastSaved,
    saveError: store.lastError,
    storage: backend instanceof GithubBackend ? 'github' : 'file',
    version: VERSION,
    uptime: Math.round((Date.now() - START_TIME) / 1000),
    maintenance: !!db.meta.maintenance,
    announcement: db.meta.announcement || ''
  };
}

function ownerUsers(query) {
  const q = String(query || '').trim().toLowerCase();
  let list = Object.values(db.users);
  if (q) list = list.filter(u => u.email.includes(q) || u.name.toLowerCase().includes(q));
  list.sort((a, b) => b.lastSeen - a.lastSeen);
  return list.slice(0, 60).map(u => ({
    email: u.email,
    name: u.name,
    coins: u.coins,
    level: eco.levelOf(u.xp),
    games: u.stats.games,
    wins: u.stats.wins,
    banned: !!u.banned,
    online: sessions.has(u.uid),
    created: u.created,
    lastSeen: u.lastSeen
  }));
}

function ownerRooms() {
  return Array.from(rooms.values()).map(r => ({
    code: r.code,
    phase: r.host.phase,
    isPublic: r.host.isPublic,
    players: r.host.humanIds().length,
    bots: r.host.botIds().length,
    round: r.host.round
  }));
}

function wordsInfo() {
  return { lists: wordbank.info(), online: onlineEnabled(), envOff: process.env.ONLINE_CHECK === '0', stats: verifier.stats() };
}

function validListKey(key) {
  return wordbank.info().some(l => l.key === key);
}

function broadcastAll(msg) {
  for (const s of sessions.values()) sendWs(s.ws, msg);
}

async function handleOwner(u, msg) {
  if (u.email !== eco.OWNER_EMAIL) return err(u.uid, 'אין הרשאה');
  const target = msg.email ? db.users[cleanEmail(msg.email)] : null;
  const reply = data => sendUser(u.uid, { type: 'owner', action: msg.action, ...data });
  switch (msg.action) {
    case 'stats':
      return reply({ stats: ownerStats(), rooms: ownerRooms() });
    case 'users':
      return reply({ users: ownerUsers(msg.query) });
    case 'give': {
      const amount = Math.max(-1000000, Math.min(1000000, Math.round(Number(msg.amount) || 0)));
      if (!target || !amount) return err(u.uid, 'משתמש או סכום לא תקינים');
      target.coins = Math.max(0, target.coins + amount);
      store.touch();
      pushMe(target);
      return reply({ ok: true, text: 'עודכן: ' + target.name + ' ← ' + target.coins + ' מטבעות', users: ownerUsers(msg.query) });
    }
    case 'ban':
    case 'unban': {
      if (!target || target.email === eco.OWNER_EMAIL) return err(u.uid, 'לא ניתן לבצע');
      target.banned = msg.action === 'ban';
      if (target.banned) {
        leaveCurrent(target.uid);
        const s = sessions.get(target.uid);
        if (s) {
          sendWs(s.ws, { type: 'banned' });
          s.ws.close();
        }
      }
      store.touch();
      return reply({ ok: true, text: target.banned ? 'נחסם' : 'החסימה הוסרה', users: ownerUsers(msg.query) });
    }
    case 'resetPw': {
      const pw = String(msg.password || '');
      if (!target || pw.length < 6) return err(u.uid, 'נדרשת סיסמה של 6 תווים לפחות');
      target.hash = await hashPassword(pw);
      target.pv = (target.pv || 0) + 1;
      const s = sessions.get(target.uid);
      if (s) s.ws.close();
      store.touch();
      return reply({ ok: true, text: 'הסיסמה אופסה', users: ownerUsers(msg.query) });
    }
    case 'delete': {
      if (!target || target.email === eco.OWNER_EMAIL) return err(u.uid, 'לא ניתן למחוק');
      leaveCurrent(target.uid);
      const s = sessions.get(target.uid);
      if (s) s.ws.close();
      delete db.users[target.email];
      usersByUid.delete(target.uid);
      store.touch();
      return reply({ ok: true, text: 'המשתמש נמחק', users: ownerUsers(msg.query) });
    }
    case 'announce':
      db.meta.announcement = String(msg.text || '').slice(0, 200);
      store.touch();
      broadcastAll({ type: 'config', config: configPayload() });
      return reply({ ok: true, text: 'ההודעה עודכנה', stats: ownerStats() });
    case 'maintenance':
      db.meta.maintenance = !!msg.on;
      store.touch();
      broadcastAll({ type: 'config', config: configPayload() });
      return reply({ ok: true, text: db.meta.maintenance ? 'מסך העדכון הופעל' : 'מסך העדכון כובה', stats: ownerStats() });
    case 'closeRoom': {
      const room = rooms.get(String(msg.code || '').toUpperCase());
      if (!room) return err(u.uid, 'החדר לא נמצא');
      for (const uid of room.members) sendUser(uid, { type: 'roomClosed' });
      destroyRoom(room);
      return reply({ ok: true, text: 'החדר נסגר', stats: ownerStats(), rooms: ownerRooms() });
    }
    case 'wordsInfo':
      return reply({ words: wordsInfo() });
    case 'wordsList': {
      if (!validListKey(msg.key)) return err(u.uid, 'רשימה לא קיימת');
      return reply({ words: wordsInfo(), wordsList: wordbank.detail(msg.key) });
    }
    case 'wordsAdd': {
      if (!validListKey(msg.key)) return err(u.uid, 'רשימה לא קיימת');
      const r = wordbank.addMany(msg.key, msg.text);
      const parts = [];
      if (r.added) parts.push('נוספו ' + r.added);
      if (r.unblocked) parts.push('שוחררו מחסימה ' + r.unblocked);
      if (r.exists) parts.push('כבר קיימות ' + r.exists);
      if (r.invalid) parts.push('לא תקינות ' + r.invalid);
      return reply({ ok: r.added + r.unblocked > 0, text: parts.join(' · ') || 'לא הוזנו מילים', words: wordsInfo(), wordsList: wordbank.detail(msg.key) });
    }
    case 'wordsRemove': {
      if (!validListKey(msg.key)) return err(u.uid, 'רשימה לא קיימת');
      const kind = ['add', 'learned', 'block', 'builtin'].includes(msg.kind) ? msg.kind : 'add';
      const r = wordbank.remove(msg.key, msg.word, kind);
      const text = !r.ok ? 'המילה לא נמצאה' : kind === 'builtin' ? 'המילה נחסמה' : kind === 'block' ? 'החסימה הוסרה' : 'המילה הוסרה';
      return reply({ ok: r.ok, text, words: wordsInfo(), wordsList: wordbank.detail(msg.key) });
    }
    case 'wordsBlock': {
      if (!validListKey(msg.key)) return err(u.uid, 'רשימה לא קיימת');
      const r = wordbank.block(msg.key, msg.word);
      return reply({ ok: r.ok, text: r.ok ? 'המילה נחסמה' : 'מילה לא תקינה', words: wordsInfo(), wordsList: wordbank.detail(msg.key) });
    }
    case 'wordsCheck': {
      if (!validListKey(msg.key)) return err(u.uid, 'רשימה לא קיימת');
      const word = String(msg.word || '').trim().slice(0, 40);
      if (!word) return err(u.uid, 'לא הוזנה מילה');
      const online = await verifier.check(msg.key, word);
      return reply({ wordsCheck: { key: msg.key, word, status: wordbank.status(msg.key, word), online }, words: wordsInfo() });
    }
    case 'wordsOnline':
      db.meta.onlineCheck = !!msg.on;
      store.touch();
      return reply({ ok: true, text: db.meta.onlineCheck ? 'הבדיקה האונליין הופעלה' : 'הבדיקה האונליין כובתה', words: wordsInfo() });
    case 'wordsClearCache':
      verifier.clearCache();
      return reply({ ok: true, text: 'המטמון נוקה', words: wordsInfo() });
    case 'saveNow':
      await store.flush();
      return reply({ ok: !store.lastError, text: store.lastError ? 'שגיאת שמירה: ' + store.lastError : 'נשמר', stats: ownerStats() });
  }
}

async function handleMessage(u, ws, msg) {
  switch (msg.type) {
    case 'createRoom': {
      leaveCurrent(u.uid);
      const room = createRoom(false);
      joinRoom(u, room);
      if (msg.mode === 'bots') {
        room.host.addBot('medium');
        room.host.addBot('medium');
      }
      return;
    }
    case 'joinRoom': {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) return err(u.uid, 'החדר לא נמצא. בדקו את הקוד');
      if (roomOf.get(u.uid) === code) return joinRoom(u, room);
      leaveCurrent(u.uid);
      const res = joinRoom(u, room);
      if (!res.ok) err(u.uid, 'החדר מלא');
      return;
    }
    case 'quickPlay': {
      leaveCurrent(u.uid);
      const room = findPublicRoom() || createRoom(true);
      joinRoom(u, room);
      return;
    }
    case 'leaveRoom':
      leaveCurrent(u.uid);
      return sendUser(u.uid, { type: 'left' });
    case 'room': {
      const code = roomOf.get(u.uid);
      const room = code && rooms.get(code);
      if (room && msg.m && typeof msg.m === 'object') room.host.handle(u.uid, msg.m);
      return;
    }
    case 'profile': {
      const name = cleanDisplayName(msg.name);
      if (name.length >= 2) {
        u.name = name;
        store.touch();
        pushMe(u);
        refreshProfile(u);
      }
      return;
    }
    case 'claimDaily': {
      const r = eco.claimDaily(u);
      store.touch();
      pushMe(u);
      return sendUser(u.uid, { type: 'daily', ...r });
    }
    case 'claimQuest': {
      const r = eco.claimQuest(u, String(msg.id));
      if (r.ok) {
        store.touch();
        pushMe(u);
      }
      return sendUser(u.uid, { type: 'questClaim', ...r });
    }
    case 'buy': {
      const r = eco.buy(u, String(msg.kind), String(msg.id));
      if (r.ok) store.touch();
      pushMe(u);
      return sendUser(u.uid, { type: 'bought', ...r });
    }
    case 'equip': {
      const r = eco.equip(u, String(msg.kind), String(msg.id));
      if (r.ok) {
        store.touch();
        refreshProfile(u);
      } else err(u.uid, r.text);
      return pushMe(u);
    }
    case 'leaderboard': {
      const rows = leaderboard(msg.kind);
      for (const r of rows) r.me = r.uid === u.uid;
      return sendUser(u.uid, { type: 'leaderboard', kind: msg.kind, rows: rows.map(({ uid, ...rest }) => rest) });
    }
    case 'owner':
      return handleOwner(u, msg);
  }
}

function refreshProfile(u) {
  const code = roomOf.get(u.uid);
  const room = code && rooms.get(code);
  if (room) room.host.updateProfile(u.uid, eco.profileOf(u));
  if (room) room.host.broadcast();
}

wss.on('connection', (ws, req) => {
  let user = null;
  let alive = true;
  const ip = clientIp(req);
  sendWs(ws, { type: 'config', config: configPayload() });
  const authTimer = setTimeout(() => {
    if (!user) ws.close();
  }, 10000);
  ws.on('pong', () => {
    alive = true;
  });
  const hb = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 20000);

  ws.on('message', async raw => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (e) {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;
    try {
      if (!user) {
        if (msg.type !== 'auth') return;
        const u = userFromToken(msg.token);
        if (!u) return sendWs(ws, { type: 'authFail' });
        if (u.banned) return sendWs(ws, { type: 'banned' });
        if (db.meta.maintenance && u.email !== eco.OWNER_EMAIL) return sendWs(ws, { type: 'config', config: configPayload() });
        user = u;
        clearTimeout(authTimer);
        const old = sessions.get(u.uid);
        if (old && old.ws !== ws) {
          sendWs(old.ws, { type: 'replaced' });
          old.ws.close();
        }
        sessions.set(u.uid, { ws, ip });
        u.lastSeen = Date.now();
        store.touch();
        sendWs(ws, { type: 'hello', me: eco.publicUser(u), shop: eco.SHOP, freeAvatars: eco.FREE_AVATARS, config: configPayload() });
        const code = roomOf.get(u.uid);
        const room = code && rooms.get(code);
        if (room && room.host.players[u.uid]) {
          room.members.add(u.uid);
          room.host.setConnected(u.uid, true);
          room.host.resendItems(u.uid);
          room.host.updateProfile(u.uid, eco.profileOf(u), true);
          sendWs(ws, { type: 'joined', code });
          room.host.broadcast();
        }
        return;
      }
      if (db.meta.maintenance && user.email !== eco.OWNER_EMAIL) return;
      if (user.banned) return;
      user.lastSeen = Date.now();
      await handleMessage(user, ws, msg);
    } catch (e) {
      console.error('message error', e);
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimer);
    clearInterval(hb);
    if (!user) return;
    const s = sessions.get(user.uid);
    if (s && s.ws === ws) {
      sessions.delete(user.uid);
      const code = roomOf.get(user.uid);
      const room = code && rooms.get(code);
      if (room) {
        if (room.host.phase === 'lobby' || room.host.phase === 'final') {
          room.members.delete(user.uid);
          roomOf.delete(user.uid);
          room.host.removePlayer(user.uid);
          if (!room.host.humanIds().length) destroyRoom(room);
        } else {
          room.host.setConnected(user.uid, false);
        }
      }
    }
  });
});

setInterval(() => {
  const now = Date.now();
  for (const room of Array.from(rooms.values())) {
    const connected = room.host.humanIds().some(id => room.host.players[id].connected);
    if (connected) room.emptySince = null;
    else if (!room.emptySince) room.emptySince = now;
    else if (now - room.emptySince > 120000) destroyRoom(room);
  }
}, 15000).unref();

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  broadcastAll({ type: 'updating' });
  try {
    await store.flush();
  } catch (e) {
    console.error(e);
  }
  setTimeout(() => process.exit(0), 1500);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, () => {
  console.log('listening on', PORT, 'version', VERSION, 'storage', backend instanceof GithubBackend ? 'github' : 'file');
});
