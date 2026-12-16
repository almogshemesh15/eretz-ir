import http from 'node:http';
import crypto from 'node:crypto';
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
import { createReports } from './reports.js';
import { createFriends } from './friends.js';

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
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const PROVIDERS = {
  google: { jwks: process.env.GOOGLE_JWKS_URL || 'https://www.googleapis.com/oauth2/v3/certs', issuers: ['https://accounts.google.com', 'accounts.google.com'], aud: GOOGLE_CLIENT_ID }
};
const jwksCache = new Map();
if (!db.meta.announcement) db.meta.announcement = '';
if (db.meta.maintenance === undefined) db.meta.maintenance = false;

const wordbank = createWordbank(db, store);
const verifierOpts = {};
if (process.env.WIKIDATA_API) verifierOpts.wikidataApi = process.env.WIKIDATA_API;
if (process.env.WIKIDATA_SPARQL) verifierOpts.sparql = process.env.WIKIDATA_SPARQL;
const verifier = createVerifier(verifierOpts);
const onlineEnabled = () => process.env.ONLINE_CHECK !== '0' && db.meta.onlineCheck !== false;

const reports = createReports(db);
const usersByUid = new Map();
for (const u of Object.values(db.users)) {
  eco.normalizeUser(u);
  usersByUid.set(u.uid, u);
}

const loginLimit = new RateLimiter(8, 10 * 60 * 1000);
const registerLimit = new RateLimiter(6, 60 * 60 * 1000);
const socialLimit = new RateLimiter(30, 10 * 60 * 1000);
const friendLimit = new RateLimiter(20, 10 * 60 * 1000);
const inviteSeen = new Map();
setInterval(() => {
  loginLimit.sweep();
  registerLimit.sweep();
  socialLimit.sweep();
  friendLimit.sweep();
  const cut = Date.now() - 60000;
  for (const [k, t] of inviteSeen) if (t < cut) inviteSeen.delete(k);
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

function banActive(u) {
  if (!u || !u.banned) return false;
  if (u.banUntil && Date.now() >= u.banUntil) {
    u.banned = false;
    u.banUntil = 0;
    u.banReason = '';
    store.touch();
    return false;
  }
  return true;
}

function banInfo(u) {
  return { reason: u.banReason || '', until: u.banUntil || 0 };
}

function cleanDisplayName(v) {
  return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 14);
}

function configPayload() {
  return { version: VERSION, maintenance: !!db.meta.maintenance, announcement: db.meta.announcement || '', googleClientId: GOOGLE_CLIENT_ID };
}

async function loadJwks(url, force) {
  const cached = jwksCache.get(url);
  if (cached && !force && Date.now() - cached.at < 3600000) return cached.keys;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('jwks ' + r.status);
    const j = await r.json();
    const keys = Array.isArray(j.keys) ? j.keys : [];
    jwksCache.set(url, { at: Date.now(), keys });
    return keys;
  } finally {
    clearTimeout(timer);
  }
}

async function verifyIdToken(provider, idToken) {
  const cfg = PROVIDERS[provider];
  if (!cfg || !cfg.aud) return null;
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) return null;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch (e) {
    return null;
  }
  if (!header || header.alg !== 'RS256' || !payload) return null;
  let jwk = (await loadJwks(cfg.jwks)).find(k => k.kid === header.kid);
  if (!jwk) jwk = (await loadJwks(cfg.jwks, true)).find(k => k.kid === header.kid);
  if (!jwk) return null;
  let valid = false;
  try {
    valid = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  } catch (e) {
    return null;
  }
  if (!valid) return null;
  if (!cfg.issuers.includes(payload.iss)) return null;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(cfg.aud)) return null;
  if (!payload.exp || payload.exp * 1000 < Date.now()) return null;
  return payload;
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

async function handleSocial(body, ip) {
  if (!socialLimit.take(ip)) return { code: 429, error: 'יותר מדי ניסיונות, נסו שוב בעוד כמה דקות' };
  const provider = body.provider === 'google' ? 'google' : '';
  if (!provider) return { code: 400, error: 'שיטת התחברות לא נתמכת' };
  if (!PROVIDERS[provider].aud) return { code: 503, error: 'ההתחברות הזו עדיין לא הופעלה באתר' };
  let claims;
  try {
    claims = await verifyIdToken(provider, body.idToken);
  } catch (e) {
    return { code: 502, error: 'לא הצלחנו לאמת את ההתחברות, נסו שוב' };
  }
  if (!claims) return { code: 401, error: 'ההתחברות נכשלה, נסו שוב' };
  const email = cleanEmail(claims.email);
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  if (!validEmail(email) || !verified) return { code: 403, error: 'האימייל בחשבון לא מאומת' };
  let u = db.users[email];
  let isNew = false;
  if (u) {
    if (banActive(u)) return { code: 403, error: 'החשבון נחסם' + (u.banReason ? ': ' + u.banReason : '') };
  } else {
    let name = cleanDisplayName(claims.name || body.name);
    if (name.length < 2) name = cleanDisplayName(email.split('@')[0]);
    if (name.length < 2) name = 'שחקן';
    u = eco.normalizeUser({ uid: randomId(6), email, name, hash: await hashPassword(randomId(24)), pv: 0, created: Date.now(), lastSeen: Date.now(), banned: false, providers: [] });
    db.users[email] = u;
    usersByUid.set(u.uid, u);
    isNew = true;
  }
  if (!Array.isArray(u.providers)) u.providers = [];
  if (!u.providers.includes(provider)) u.providers.push(provider);
  store.touch();
  return { code: 200, token: issueToken(u), isNew };
}

async function handleLogin(body, ip) {
  const email = cleanEmail(body.email);
  const key = ip + '|' + email;
  if (!loginLimit.take(key)) return { code: 429, error: 'יותר מדי ניסיונות, נסו שוב בעוד כמה דקות' };
  const u = db.users[email];
  const ok = u && (await verifyPassword(String(body.password || ''), u.hash));
  if (!ok) return { code: 401, error: 'אימייל או סיסמה שגויים' };
  if (banActive(u)) return { code: 403, error: 'החשבון נחסם' + (u.banReason ? ': ' + u.banReason : '') };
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
    if (url.pathname === '/api/social' && req.method === 'POST') {
      const out = await handleSocial(await readBody(req), clientIp(req));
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

function presenceOf(uid) {
  const s = sessions.get(uid);
  const online = !!(s && s.ws.readyState === 1);
  const code = roomOf.get(uid);
  const room = online && code ? rooms.get(code) : null;
  let info = null;
  if (room) {
    const hh = room.host;
    info = { code, phase: hh.phase, isPublic: hh.isPublic, players: hh.order.length, max: hh.isPublic ? 12 : hh.settings.maxPlayers, spectating: !!hh.spectators[uid], canSpectate: hh.allowsSpectators() };
  }
  return { online, room: info };
}

const friends = createFriends({
  usersByUid,
  store,
  presence: presenceOf,
  push: (uid, event) => {
    const t = usersByUid.get(uid);
    if (t) sendUser(uid, { type: 'friends', ...friends.list(t), event: event || null });
  }
});

const presenceTimers = new Map();
function notifyFriendsOf(uid) {
  if (presenceTimers.has(uid)) return;
  presenceTimers.set(
    uid,
    setTimeout(() => {
      presenceTimers.delete(uid);
      const u = usersByUid.get(uid);
      if (!u) return;
      friends.ensure(u);
      for (const fid of u.friends) {
        const t = usersByUid.get(fid);
        if (t && sessions.has(fid)) sendUser(fid, { type: 'friends', ...friends.list(t), event: null });
      }
    }, 800)
  );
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
  room.host = new Host(code, emit, hooks, { isPublic, allowForceEnd: process.env.ALLOW_FORCE_END === '1', soloWaitMs: Number(process.env.SOLO_WAIT_MS) || 0 });
  rooms.set(code, room);
  return room;
}

function destroyRoom(room) {
  for (const uid of room.members) if (room.host.spectators[uid] && !room.host.players[uid]) sendUser(uid, { type: 'left' });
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
  notifyFriendsOf(uid);
}

function joinRoom(u, room, spectate) {
  const hh = room.host;
  const asSpec = !hh.players[u.uid] && (!!spectate || !!hh.spectators[u.uid]);
  const res = asSpec ? hh.addSpectator(u.uid, eco.profileOf(u)) : hh.addPlayer(u.uid, eco.profileOf(u));
  if (!res.ok) return res;
  room.members.add(u.uid);
  room.emptySince = null;
  roomOf.set(u.uid, room.code);
  sendUser(u.uid, { type: 'joined', code: room.code });
  hh.broadcast();
  notifyFriendsOf(u.uid);
  return res;
}

function joinError(res) {
  if (res.code === 'nospec') return 'המארח לא אפשר צפייה בחדר הזה';
  if (res.code === 'specfull') return 'יש יותר מדי צופים בחדר';
  return 'החדר מלא. אפשר להצטרף כצופה';
}

function enterRoom(u, code, spectate) {
  const room = rooms.get(code);
  if (!room) return err(u.uid, 'החדר לא נמצא. בדקו את הקוד');
  if (roomOf.get(u.uid) === code) return joinRoom(u, room, spectate);
  leaveCurrent(u.uid);
  const res = joinRoom(u, room, spectate);
  if (!res.ok) err(u.uid, joinError(res));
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
  const list = Object.values(db.users).filter(u => !banActive(u) && u.stats.games > 0);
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
    banned: users.filter(u => banActive(u)).length,
    saved: store.lastSaved,
    saveError: store.lastError,
    storage: backend instanceof GithubBackend ? 'github' : 'file',
    version: VERSION,
    uptime: Math.round((Date.now() - START_TIME) / 1000),
    maintenance: !!db.meta.maintenance,
    announcement: db.meta.announcement || '',
    reportsNew: reports.counts().new,
    reportsOpen: reports.counts().open
  };
}

const ownerView = { query: '', filter: 'all', sort: 'seen' };
const OWNER_FILTERS = ['all', 'online', 'banned', 'new', 'noGames', 'rich'];
const OWNER_SORTS = ['seen', 'coins', 'level', 'games', 'created', 'name'];
const KIND_KEYS = { avatar: 'avatars', frame: 'frames', fx: 'fx', title: 'titles', theme: 'themes' };
const SHOP_ITEMS = ['hint', 'double', 'shield', 'xpboost'];

function ownerUserRow(u) {
  return {
    email: u.email,
    name: u.name,
    avatar: u.avatar,
    coins: u.coins,
    xp: u.xp,
    level: eco.levelOf(u.xp),
    games: u.stats.games,
    wins: u.stats.wins,
    banned: banActive(u),
    banUntil: u.banUntil || 0,
    online: sessions.has(u.uid),
    inRoom: roomOf.get(u.uid) || '',
    isOwner: u.email === eco.OWNER_EMAIL,
    hasNote: !!u.note,
    created: u.created,
    lastSeen: u.lastSeen
  };
}

function ownerUsers(view) {
  const v = view || ownerView;
  const q = String(v.query || '').trim().toLowerCase();
  let list = Object.values(db.users);
  if (q) list = list.filter(u => u.email.includes(q) || u.name.toLowerCase().includes(q) || String(u.uid) === q);
  const now = Date.now();
  if (v.filter === 'online') list = list.filter(u => sessions.has(u.uid));
  else if (v.filter === 'banned') list = list.filter(u => banActive(u));
  else if (v.filter === 'new') list = list.filter(u => now - u.created < 7 * 86400000);
  else if (v.filter === 'noGames') list = list.filter(u => !u.stats.games);
  else if (v.filter === 'rich') list = list.filter(u => u.coins >= 1000);
  const keys = {
    seen: (a, b) => b.lastSeen - a.lastSeen,
    coins: (a, b) => b.coins - a.coins,
    level: (a, b) => b.xp - a.xp,
    games: (a, b) => b.stats.games - a.stats.games,
    created: (a, b) => b.created - a.created,
    name: (a, b) => a.name.localeCompare(b.name, 'he')
  };
  list.sort(keys[v.sort] || keys.seen);
  return { users: list.slice(0, 100).map(ownerUserRow), usersTotal: list.length, usersAll: Object.keys(db.users).length, view: { query: v.query, filter: v.filter, sort: v.sort } };
}

function ownerUserDetail(u) {
  const row = ownerUserRow(u);
  return Object.assign(row, {
    uid: u.uid,
    xpFrom: eco.xpForLevel(row.level),
    xpTo: eco.xpForLevel(row.level + 1),
    equipped: u.equipped,
    owned: u.owned,
    inv: u.inv,
    boostGames: u.boostGames,
    streak: u.daily.streak,
    dailyLast: u.daily.last,
    earnedToday: u.earned.date === eco.todayKey() ? u.earned.coins : 0,
    stats: u.stats,
    ach: u.ach,
    banReason: u.banReason || '',
    providers: Array.isArray(u.providers) ? u.providers : [],
    note: u.note || ''
  });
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

function ownerLogPush(text) {
  if (!Array.isArray(db.meta.ownerLog)) db.meta.ownerLog = [];
  db.meta.ownerLog.unshift({ t: Date.now(), text: String(text).slice(0, 200) });
  if (db.meta.ownerLog.length > 150) db.meta.ownerLog.length = 150;
}

function clampInt(v, min, max) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, n));
}

function kickSession(t, payload) {
  const s = sessions.get(t.uid);
  if (!s) return;
  if (payload) sendWs(s.ws, payload);
  s.ws.close();
}

async function handleOwner(u, msg) {
  if (u.email !== eco.OWNER_EMAIL) return err(u.uid, 'אין הרשאה');
  const target = msg.email ? db.users[cleanEmail(msg.email)] : null;
  const reply = data => sendUser(u.uid, { type: 'owner', action: msg.action, ...data });
  const isSelf = !!target && target.email === eco.OWNER_EMAIL;
  const need = () => err(u.uid, 'המשתמש לא נמצא');
  const done = (text, t, extra) => {
    store.touch();
    ownerLogPush(text + (t ? ' · ' + t.name + ' (' + t.email + ')' : ''));
    if (t && db.users[t.email]) {
      pushMe(t);
      refreshProfile(t);
    }
    return reply({ ok: true, text, ...ownerUsers(), user: t && db.users[t.email] ? ownerUserDetail(t) : undefined, ...(extra || {}) });
  };
  switch (msg.action) {
    case 'stats':
      return reply({ stats: ownerStats(), rooms: ownerRooms() });
    case 'reports':
      return reply({ reports: reports.list(msg.filter), reportCounts: reports.counts(), reportFilter: msg.filter || 'all' });
    case 'reportSet': {
      const r = reports.set(String(msg.id), { status: msg.status, reply: msg.reply });
      if (!r) return err(u.uid, 'הדיווח לא נמצא');
      store.touch();
      ownerLogPush('דיווח ' + r.id + ' → ' + r.status + ' · ' + r.name);
      pingReporter(r);
      return reply({ ok: true, text: 'הדיווח עודכן', reports: reports.list(msg.filter), reportCounts: reports.counts(), reportFilter: msg.filter || 'all', stats: ownerStats() });
    }
    case 'reportDelete': {
      if (!reports.remove(String(msg.id))) return err(u.uid, 'הדיווח לא נמצא');
      store.touch();
      return reply({ ok: true, text: 'הדיווח נמחק', reports: reports.list(msg.filter), reportCounts: reports.counts(), reportFilter: msg.filter || 'all', stats: ownerStats() });
    }
    case 'reportsClear': {
      const n = reports.clearClosed();
      store.touch();
      ownerLogPush('נוקו ' + n + ' דיווחים סגורים');
      return reply({ ok: true, text: 'נוקו ' + n + ' דיווחים סגורים', reports: reports.list(msg.filter), reportCounts: reports.counts(), reportFilter: msg.filter || 'all', stats: ownerStats() });
    }
    case 'reportBan': {
      const r = reports.find(String(msg.id));
      const t = r && usersByUid.get(r.uid);
      if (!t || t.email === eco.OWNER_EMAIL) return err(u.uid, 'המשתמש לא נמצא');
      t.reportBan = !t.reportBan;
      store.touch();
      ownerLogPush((t.reportBan ? 'נחסמו דיווחים' : 'שוחררו דיווחים') + ' · ' + t.name + ' (' + t.email + ')');
      return reply({ ok: true, text: t.reportBan ? 'המשתמש לא יוכל לשלוח דיווחים' : 'המשתמש יכול לשלוח דיווחים שוב', reports: reports.list(msg.filter), reportCounts: reports.counts(), reportFilter: msg.filter || 'all' });
    }
    case 'users': {
      if (typeof msg.query === 'string') ownerView.query = msg.query.slice(0, 60);
      if (OWNER_FILTERS.includes(msg.filter)) ownerView.filter = msg.filter;
      if (OWNER_SORTS.includes(msg.sort)) ownerView.sort = msg.sort;
      return reply(ownerUsers());
    }
    case 'user':
      if (!target) return need();
      return reply({ user: ownerUserDetail(target), ...ownerUsers() });
    case 'log':
      return reply({ log: db.meta.ownerLog || [] });
    case 'give': {
      const amount = clampInt(msg.amount, -1000000, 1000000);
      if (!target || !amount) return err(u.uid, 'משתמש או סכום לא תקינים');
      target.coins = Math.max(0, target.coins + amount);
      return done((amount > 0 ? 'נוספו ' : 'הורדו ') + Math.abs(amount) + ' מטבעות, סה"כ ' + target.coins, target);
    }
    case 'setCoins': {
      const v = clampInt(msg.value, 0, 1000000000);
      if (!target || v === null) return err(u.uid, 'משתמש או סכום לא תקינים');
      target.coins = v;
      return done('המטבעות נקבעו ל-' + v, target);
    }
    case 'setLevel': {
      const v = clampInt(msg.value, 1, 200);
      if (!target || v === null) return err(u.uid, 'משתמש או רמה לא תקינים');
      target.xp = eco.xpForLevel(v);
      return done('הרמה נקבעה ל-' + v, target);
    }
    case 'giveXp': {
      const v = clampInt(msg.amount, -10000000, 10000000);
      if (!target || !v) return err(u.uid, 'משתמש או כמות לא תקינים');
      target.xp = Math.max(0, target.xp + v);
      return done((v > 0 ? 'נוסף ניסיון ' : 'הופחת ניסיון ') + Math.abs(v) + ', רמה ' + eco.levelOf(target.xp), target);
    }
    case 'setItem': {
      const item = String(msg.item || '');
      const v = clampInt(msg.value, 0, 9999);
      if (!target || v === null || !SHOP_ITEMS.includes(item)) return err(u.uid, 'פריט לא תקין');
      if (item === 'xpboost') target.boostGames = v;
      else target.inv[item] = v;
      const label = (eco.SHOP.items.find(x => x.id === item) || {}).name || item;
      return done(label + ' נקבע ל-' + v, target);
    }
    case 'setOwned': {
      const key = KIND_KEYS[msg.kind];
      const id = String(msg.id || '');
      if (!target || !key || !eco.SHOP[key].some(x => x.id === id)) return err(u.uid, 'פריט לא תקין');
      const list = target.owned[key];
      const has = list.includes(id);
      if (msg.on && !has) list.push(id);
      if (!msg.on && has) {
        list.splice(list.indexOf(id), 1);
        if (msg.kind === 'avatar') {
          if (target.avatar === id) target.avatar = '🙂';
        } else if (target.equipped[msg.kind] === id) target.equipped[msg.kind] = '';
      }
      return done((msg.on ? 'ניתן פריט ' : 'הוסר פריט ') + id, target);
    }
    case 'ownAll':
    case 'ownNone': {
      if (!target) return need();
      for (const kind of Object.keys(KIND_KEYS)) {
        const key = KIND_KEYS[kind];
        target.owned[key] = msg.action === 'ownAll' ? eco.SHOP[key].map(x => x.id) : [];
      }
      if (msg.action === 'ownNone') {
        target.equipped = { frame: '', fx: '', title: '', theme: '' };
        if (!eco.FREE_AVATARS.includes(target.avatar)) target.avatar = '🙂';
      }
      return done(msg.action === 'ownAll' ? 'ניתנו כל פריטי החנות' : 'כל פריטי החנות הוסרו', target);
    }
    case 'setAvatar': {
      const v = String(msg.value || '').trim().slice(0, 8);
      if (!target || !v) return err(u.uid, 'אווטאר לא תקין');
      target.avatar = v;
      return done('האווטאר עודכן', target);
    }
    case 'rename': {
      const name = cleanDisplayName(msg.name);
      if (!target || name.length < 2) return err(u.uid, 'שם חייב להכיל לפחות 2 תווים');
      const old = target.name;
      target.name = name;
      return done('השם שונה מ-' + old + ' ל-' + name, target);
    }
    case 'setEmail': {
      const email = cleanEmail(msg.newEmail);
      if (!target || isSelf) return err(u.uid, 'לא ניתן לשנות אימייל למשתמש הזה');
      if (!validEmail(email)) return err(u.uid, 'כתובת אימייל לא תקינה');
      if (email === eco.OWNER_EMAIL || db.users[email]) return err(u.uid, 'האימייל כבר בשימוש');
      const old = target.email;
      delete db.users[old];
      target.email = email;
      db.users[email] = target;
      return done('האימייל שונה מ-' + old, target, { goneEmail: old });
    }
    case 'setStreak': {
      const v = clampInt(msg.value, 0, 9999);
      if (!target || v === null) return err(u.uid, 'ערך לא תקין');
      target.daily.streak = v;
      return done('הרצף היומי נקבע ל-' + v, target);
    }
    case 'resetDaily': {
      if (!target) return need();
      target.daily.last = '';
      target.earned = { date: '', coins: 0 };
      return done('הבונוס היומי והמכסה היומית אופסו', target);
    }
    case 'resetStats': {
      if (!target) return need();
      target.stats = eco.newStats();
      target.ach = [];
      target.quests = { date: '', list: [] };
      return done('הסטטיסטיקות וההישגים אופסו', target);
    }
    case 'resetAccount': {
      if (!target || isSelf) return err(u.uid, 'לא ניתן לאפס את החשבון הזה');
      const fresh = eco.newUserFields();
      for (const k of Object.keys(fresh)) target[k] = fresh[k];
      target.note = target.note || '';
      return done('החשבון אופס להתחלה', target);
    }
    case 'ban': {
      if (!target || isSelf) return err(u.uid, 'לא ניתן לחסום את המשתמש הזה');
      const minutes = clampInt(msg.minutes, 0, 525600) || 0;
      target.banned = true;
      target.banReason = String(msg.reason || '').trim().slice(0, 120);
      target.banUntil = minutes ? Date.now() + minutes * 60000 : 0;
      leaveCurrent(target.uid);
      kickSession(target, { type: 'banned', ...banInfo(target) });
      return done(minutes ? 'נחסם ל-' + minutes + ' דקות' : 'נחסם לצמיתות', target);
    }
    case 'unban': {
      if (!target) return need();
      target.banned = false;
      target.banUntil = 0;
      target.banReason = '';
      return done('החסימה הוסרה', target);
    }
    case 'kickRoom': {
      if (!target) return need();
      if (!roomOf.get(target.uid)) return err(u.uid, 'המשתמש לא נמצא בחדר');
      leaveCurrent(target.uid);
      sendUser(target.uid, { type: 'roomClosed' });
      return done('המשתמש הוצא מהחדר', target);
    }
    case 'logout': {
      if (!target || isSelf) return err(u.uid, 'לא ניתן לנתק את המשתמש הזה');
      target.pv = (target.pv || 0) + 1;
      leaveCurrent(target.uid);
      kickSession(target, { type: 'authFail' });
      return done('המשתמש נותק וצריך להתחבר מחדש', target);
    }
    case 'notify': {
      const text = String(msg.text || '').trim().slice(0, 300);
      if (!target || !text) return err(u.uid, 'נדרשת הודעה');
      if (!sessions.has(target.uid)) return err(u.uid, 'המשתמש לא מחובר כרגע');
      sendUser(target.uid, { type: 'notice', text });
      return done('ההודעה נשלחה', target);
    }
    case 'note': {
      if (!target) return need();
      target.note = String(msg.text || '').trim().slice(0, 300);
      return done('ההערה נשמרה', target);
    }
    case 'bulkGive': {
      const amount = clampInt(msg.amount, -100000, 100000);
      if (!amount) return err(u.uid, 'סכום לא תקין');
      let n = 0;
      for (const t of Object.values(db.users)) {
        if (banActive(t)) continue;
        if (msg.scope === 'online' && !sessions.has(t.uid)) continue;
        t.coins = Math.max(0, t.coins + amount);
        pushMe(t);
        n += 1;
      }
      return done((amount > 0 ? 'נוספו ' : 'הורדו ') + Math.abs(amount) + ' מטבעות ל-' + n + ' משתמשים', null);
    }
    case 'resetPw': {
      const pw = String(msg.password || '');
      if (!target || pw.length < 6) return err(u.uid, 'נדרשת סיסמה של 6 תווים לפחות');
      target.hash = await hashPassword(pw);
      target.pv = (target.pv || 0) + 1;
      kickSession(target);
      return done('הסיסמה אופסה', target);
    }
    case 'delete': {
      if (!target || isSelf) return err(u.uid, 'לא ניתן למחוק');
      leaveCurrent(target.uid);
      kickSession(target);
      delete db.users[target.email];
      usersByUid.delete(target.uid);
      return done('המשתמש ' + target.name + ' נמחק', null, { goneEmail: target.email });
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
    case 'ping':
      return sendWs(ws, { type: 'pong' });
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
      return enterRoom(u, code, !!msg.spectate);
    }
    case 'friends':
      return sendUser(u.uid, { type: 'friends', ...friends.list(u), event: null });
    case 'friendRequest': {
      if (!friendLimit.take(u.uid)) return sendUser(u.uid, { type: 'friendResult', ok: false, text: 'יותר מדי בקשות, נסו שוב בעוד כמה דקות' });
      return sendUser(u.uid, { type: 'friendResult', ...friends.request(u, msg.code) });
    }
    case 'friendAccept':
      return sendUser(u.uid, { type: 'friendResult', ...friends.accept(u, String(msg.uid || '')) });
    case 'friendDecline':
      return sendUser(u.uid, { type: 'friendResult', ...friends.decline(u, String(msg.uid || '')) });
    case 'friendCancel':
      return sendUser(u.uid, { type: 'friendResult', ...friends.cancel(u, String(msg.uid || '')) });
    case 'friendRemove':
      return sendUser(u.uid, { type: 'friendResult', ...friends.remove(u, String(msg.uid || '')) });
    case 'friendInvite': {
      const code = roomOf.get(u.uid);
      const room = code && rooms.get(code);
      if (!room) return err(u.uid, 'צריך להיות בחדר כדי להזמין');
      if (room.host.isPublic) return err(u.uid, 'אי אפשר להזמין למשחק מהיר');
      const tuid = String(msg.uid || '');
      const t = usersByUid.get(tuid);
      if (!t || !friends.areFriends(u, tuid)) return err(u.uid, 'אפשר להזמין רק חברים');
      if (!presenceOf(tuid).online) return err(u.uid, t.name + ' לא מחובר/ת עכשיו');
      if (room.host.isMember(tuid)) return err(u.uid, t.name + ' כבר בחדר');
      const key = u.uid + '>' + tuid;
      if (Date.now() - (inviteSeen.get(key) || 0) < 15000) return err(u.uid, 'כבר הזמנת את ' + t.name + ' ממש עכשיו');
      inviteSeen.set(key, Date.now());
      sendUser(tuid, { type: 'invite', from: { uid: u.uid, name: u.name, emoji: u.avatar }, code, canSpectate: room.host.allowsSpectators() });
      return sendUser(u.uid, { type: 'info', text: 'ההזמנה נשלחה ל-' + t.name });
    }
    case 'friendJoin': {
      const tuid = String(msg.uid || '');
      if (!friends.areFriends(u, tuid)) return err(u.uid, 'אפשר להצטרף רק לחברים');
      const code = roomOf.get(tuid);
      if (!code || !rooms.has(code)) return err(u.uid, 'החבר/ה לא בחדר עכשיו');
      return enterRoom(u, code, !!msg.spectate);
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
    case 'report': {
      const code = roomOf.get(u.uid);
      const room = code && rooms.get(code);
      const c = msg.ctx && typeof msg.ctx === 'object' ? msg.ctx : {};
      const res = reports.submit(u, msg, { room: code || '', phase: room ? room.host.phase : '', screen: c.screen, round: room ? room.host.round : '', letter: room ? room.host.letter : '', ver: c.ver, ua: c.ua });
      if (res.ok) {
        store.touch();
        notifyOwnerReport(res);
      }
      sendUser(u.uid, { type: 'reportAck', ok: res.ok, text: res.text, mine: reports.mine(u.uid) });
      return;
    }
    case 'myReports':
      if (msg.seen) {
        reports.markSeen(u.uid);
        store.touch();
      }
      return sendUser(u.uid, { type: 'myReports', mine: reports.mine(u.uid) });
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

let lastOwnerPing = 0;

function notifyOwnerReport(res) {
  const owner = db.users[eco.OWNER_EMAIL];
  if (!owner) return;
  const now = Date.now();
  const quiet = now - lastOwnerPing < 30000;
  lastOwnerPing = now;
  sendUser(owner.uid, { type: 'reportPing', count: reports.counts().new, text: res.merged ? '' : '📬 דיווח חדש: ' + res.report.name, quiet });
}

function pingReporter(r) {
  const targets = [r.uid].concat(r.also || []);
  for (const uid of targets) {
    sendUser(uid, { type: 'myReports', mine: reports.mine(uid), updated: true });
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
        if (banActive(u)) return sendWs(ws, { type: 'banned', ...banInfo(u) });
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
        sendWs(ws, { type: 'myReports', mine: reports.mine(u.uid), quiet: true });
        const code = roomOf.get(u.uid);
        const room = code && rooms.get(code);
        sendWs(ws, { type: 'friends', ...friends.list(u), event: null });
        notifyFriendsOf(u.uid);
        if (room && room.host.isMember(u.uid)) {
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
      if (banActive(user)) return;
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
      notifyFriendsOf(user.uid);
      const code = roomOf.get(user.uid);
      const room = code && rooms.get(code);
      if (room) {
        room.host.setConnected(user.uid, false);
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
