import { LETTERS, HARD_LETTERS, CATEGORIES, firstLetter, fold, clean, isWord, inDictionary, pickWord, hintFor, dictKeyOf } from './words.js';

export const MAX_PLAYERS = 12;
export const MAX_CATEGORIES = 12;
export const MAX_ANSWER = 40;
export const SCORE = { unique: 10, shared: 5 };
export const ITEM_LIMITS = { double: 1, shield: 1, hint: 3 };
export const BOT_LEVELS = { easy: 0.5, medium: 0.75, hard: 0.95 };
const CHECK_TIMEOUT = 20000;
const BOT_NAMES = ['רובי', 'בוטי', 'ננו', 'פיקסל', 'סקיפי', 'זיגי', 'בלינק', 'טורבו', 'ג׳יני', 'מגה', 'לייזר', 'קוסמו'];

export function defaultSettings() {
  return {
    rounds: 3,
    roundTime: 180,
    reviewTime: 45,
    categories: CATEGORIES.filter(c => c.def).map(c => c.id),
    customCategories: [],
    hardLetters: true,
    maxPlayers: MAX_PLAYERS,
    rerollCount: 1,
    autoReject: true,
    spectators: true
  };
}

export const PLAYER_CHOICES = [2, 3, 4, 5, 6, 8, 10, 12];

export function sanitizeSettings(input, current, minPlayers) {
  const s = Object.assign({}, current);
  const num = (v, allowed, fallback) => (allowed.includes(Number(v)) ? Number(v) : fallback);
  s.rounds = num(input.rounds, [1, 2, 3, 4, 5, 6, 8, 10], s.rounds);
  s.roundTime = num(input.roundTime, [60, 90, 120, 180, 240, 300], s.roundTime);
  s.reviewTime = num(input.reviewTime, [20, 30, 45, 60, 90], s.reviewTime);
  s.hardLetters = input.hardLetters === undefined ? current.hardLetters !== false : !!input.hardLetters;
  s.rerollCount = num(input.rerollCount, [0, 1, 2, 3, 5], current.rerollCount === undefined ? 1 : current.rerollCount);
  delete s.letterReroll;
  s.autoReject = input.autoReject === undefined ? current.autoReject !== false : !!input.autoReject;
  s.spectators = input.spectators === undefined ? current.spectators !== false : !!input.spectators;
  const wantMax = Number(input.maxPlayers === undefined ? current.maxPlayers : input.maxPlayers);
  const floor = Math.max(2, Number(minPlayers) || 0);
  const okMax = PLAYER_CHOICES.filter(x => x >= floor);
  s.maxPlayers = PLAYER_CHOICES.includes(wantMax) && wantMax >= floor ? wantMax : okMax.length ? okMax[0] : MAX_PLAYERS;
  const custom = [];
  for (const raw of Array.isArray(input.customCategories) ? input.customCategories : []) {
    const name = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    if (name && !custom.includes(name) && !CATEGORIES.some(c => c.id === name)) custom.push(name);
    if (custom.length >= 8) break;
  }
  s.customCategories = custom;
  const known = new Set([...CATEGORIES.map(c => c.id), ...custom]);
  const picked = [];
  for (const c of Array.isArray(input.categories) ? input.categories : []) {
    if (known.has(c) && !picked.includes(c)) picked.push(c);
    if (picked.length >= MAX_CATEGORIES) break;
  }
  s.categories = picked.length ? picked : current.categories;
  return s;
}

export function categoryEmoji(name) {
  const c = CATEGORIES.find(x => x.id === name);
  return c ? c.emoji : '✏️';
}

function cleanName(name) {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 14);
  return n || 'שחקן';
}

function classify(text, letter, category) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_ANSWER);
  if (!isWord(t)) return { text: '', norm: '', status: 'empty', dict: false };
  const first = firstLetter(t);
  if (first !== letter) return { text: t, norm: fold(t), status: 'badletter', dict: false };
  return { text: t, norm: fold(t), status: 'ok', dict: inDictionary(category, t) };
}

const MAX_SPECTATORS = 20;

const noHooks = {
  consume: () => true,
  onFinish: () => ({}),
  verify: () => Promise.resolve(null)
};

export class Host {
  constructor(code, emit, hooks, opts) {
    this.code = code;
    this.emit = emit;
    this.hooks = Object.assign({}, noHooks, hooks || {});
    this.isPublic = !!(opts && opts.isPublic);
    this.allowForceEnd = !!(opts && opts.allowForceEnd);
    this.soloWaitMs = (opts && opts.soloWaitMs) > 0 ? opts.soloWaitMs : 20 * 60 * 1000;
    this.locked = this.isPublic;
    this.phase = 'lobby';
    this.hostId = null;
    this.settings = defaultSettings();
    this.players = {};
    this.order = [];
    this.spectators = {};
    this.specOrder = [];
    this.round = 0;
    this.letter = '';
    this.usedLetters = [];
    this.creatorId = null;
    this.letterVotes = [];
    this.doneVotes = [];
    this.rerollsUsed = 0;
    this.playStart = 0;
    this.cats = [];
    this.answers = {};
    this.used = {};
    this.endsAt = null;
    this.phaseTotal = 0;
    this.review = null;
    this.lastResult = null;
    this.history = [];
    this.awards = null;
    this.rewards = null;
    this.chatLog = [];
    this.botTimers = [];
    this.botSeq = 0;
    this.autoStartAt = null;
    this.soloSince = null;
    this.pending = null;
    this.lastSync = 0;
    this.createdAt = Date.now();
    this.timer = setInterval(() => this.tick(), 250);
  }

  destroy() {
    clearInterval(this.timer);
    if (this.pending) clearTimeout(this.pending);
    this.clearBotTimers();
  }

  now() {
    return Date.now();
  }

  humanIds() {
    return this.order.filter(id => !this.players[id].bot);
  }

  botIds() {
    return this.order.filter(id => this.players[id].bot);
  }

  activeIds() {
    return this.order.filter(id => this.players[id].active && this.players[id].connected);
  }

  participants() {
    return this.order.filter(id => this.players[id].active);
  }

  hasBots() {
    return this.botIds().length > 0;
  }

  allowsSpectators() {
    return !this.isPublic && this.settings.spectators !== false;
  }

  isMember(id) {
    return !!this.players[id] || !!this.spectators[id];
  }

  addSpectator(id, profile) {
    if (this.players[id]) return { ok: false, code: 'player' };
    const existing = this.spectators[id];
    if (existing) {
      existing.connected = true;
      existing.lastSeen = this.now();
      this.updateProfile(id, profile, true);
      this.broadcast();
      return { ok: true, rejoined: true };
    }
    if (!this.allowsSpectators()) return { ok: false, code: 'nospec' };
    if (this.specOrder.length >= MAX_SPECTATORS) return { ok: false, code: 'specfull' };
    const sp = {
      id,
      name: cleanName(profile && profile.name),
      emoji: (profile && profile.emoji) || '🙂',
      level: (profile && profile.level) || 1,
      frame: (profile && profile.frame) || '',
      fx: (profile && profile.fx) || '',
      title: (profile && profile.title) || '',
      connected: true,
      lastSeen: this.now()
    };
    this.spectators[id] = sp;
    this.specOrder.push(id);
    this.send(null, { type: 'toast', text: '👀 ' + sp.emoji + ' ' + sp.name + ' צופה בחדר' });
    this.broadcast();
    return { ok: true };
  }

  removeSpectator(id, silent) {
    const sp = this.spectators[id];
    if (!sp) return;
    delete this.spectators[id];
    this.specOrder = this.specOrder.filter(x => x !== id);
    if (!silent) this.broadcast();
  }

  becomePlayer(id) {
    const sp = this.spectators[id];
    if (!sp) return;
    const res = this.addPlayer(id, sp);
    if (res.ok) {
      this.removeSpectator(id, true);
      this.broadcast();
    } else this.send(id, { type: 'notice', text: 'החדר מלא, אי אפשר להצטרף כשחקן' });
  }

  handleSpectator(pid, sp, msg) {
    sp.lastSeen = this.now();
    if (msg.type === 'becomePlayer') return this.becomePlayer(pid);
    if (msg.type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 200);
      if (!text) return;
      const entry = { from: pid, name: '👀 ' + sp.name, emoji: sp.emoji, text, ts: this.now() };
      this.chatLog.push(entry);
      if (this.chatLog.length > 60) this.chatLog.shift();
      this.send(null, { type: 'chat', entry });
    }
  }

  send(pid, msg) {
    this.emit(pid, msg);
  }

  addPlayer(id, profile, opts) {
    const existing = this.players[id];
    if (existing) {
      existing.connected = true;
      existing.lastSeen = this.now();
      this.updateProfile(id, profile, true);
      this.restoreCreator(id);
      this.broadcast();
      return { ok: true, rejoined: true };
    }
    const cap = Math.min(MAX_PLAYERS, this.isPublic ? MAX_PLAYERS : Number(this.settings.maxPlayers) || MAX_PLAYERS);
    if (this.order.length >= cap) return { ok: false, code: 'full' };
    const bot = !!(opts && opts.bot);
    this.players[id] = {
      id,
      bot,
      botLevel: bot ? opts.level || 'medium' : null,
      name: cleanName(profile && profile.name),
      emoji: (profile && profile.emoji) || '🙂',
      level: (profile && profile.level) || 1,
      frame: (profile && profile.frame) || '',
      fx: (profile && profile.fx) || '',
      title: (profile && profile.title) || '',
      score: 0,
      connected: true,
      active: this.phase === 'lobby' || this.phase === 'final',
      lastSeen: this.now(),
      stats: { unique: 0, valid: 0, rejected: 0, best: 0 }
    };
    this.order.push(id);
    if (!bot && !this.hostId) this.hostId = id;
    if (!bot && !this.creatorId) this.creatorId = id;
    if (!bot) this.restoreCreator(id);
    if (!bot) this.send(null, { type: 'toast', text: this.players[id].emoji + ' ' + this.players[id].name + ' הצטרף/ה' });
    this.broadcast();
    return { ok: true };
  }

  restoreCreator(id) {
    if (this.isPublic || id !== this.creatorId || this.hostId === id) return;
    if (this.phase !== 'lobby' && this.phase !== 'final') return;
    this.hostId = id;
    this.send(null, { type: 'toast', text: '👑 ' + this.players[id].name + ' חזר להיות המארח' });
  }

  updateProfile(id, profile, silent) {
    const p = this.players[id] || this.spectators[id];
    if (!p || !profile) return;
    p.name = cleanName(profile.name);
    p.emoji = profile.emoji || p.emoji;
    p.level = profile.level || p.level;
    p.frame = profile.frame || '';
    p.fx = profile.fx || '';
    p.title = profile.title || '';
    if (!silent) this.broadcast();
  }

  resendItems(id) {
    const u = this.used[id];
    if (u && u.double) this.send(id, { type: 'itemUsed', item: 'double', cat: u.double });
    if (u && u.shield) this.send(id, { type: 'itemUsed', item: 'shield', cat: u.shield });
    if ((this.phase === 'playing' || this.phase === 'collecting') && this.answers[id]) this.send(id, { type: 'myAnswers', round: this.round, answers: this.answers[id] });
  }

  setConnected(id, connected) {
    const sp = this.spectators[id];
    if (sp) {
      if (sp.connected === connected) return;
      sp.connected = connected;
      sp.lastSeen = this.now();
      this.broadcast();
      return;
    }
    const p = this.players[id];
    if (!p || p.bot) return;
    if (p.connected === connected) return;
    p.connected = connected;
    p.lastSeen = this.now();
    if (!connected) {
      this.send(null, { type: 'toast', text: p.emoji + ' ' + p.name + ' התנתק/ה' });
      if (this.phase === 'review') this.checkAllReady();
    }
    this.broadcast();
  }

  removePlayer(id) {
    const p = this.players[id];
    if (!p) return;
    delete this.players[id];
    this.order = this.order.filter(x => x !== id);
    delete this.answers[id];
    if (!p.bot) this.send(null, { type: 'toast', text: p.emoji + ' ' + p.name + ' עזב/ה' });
    if (this.hostId === id) this.pickNewHost();
    if (this.phase === 'review') this.checkAllReady();
    this.broadcast();
  }

  pickNewHost() {
    const next = this.humanIds().find(id => this.players[id].connected);
    if (next && next !== this.hostId) {
      this.hostId = next;
      this.send(null, { type: 'toast', text: '👑 ' + this.players[next].name + ' הוא המארח החדש' });
      return true;
    }
    return false;
  }

  scheduleBroadcast(ms) {
    if (this.pending) return;
    this.pending = setTimeout(() => {
      this.pending = null;
      this.broadcast();
    }, ms || 150);
  }

  broadcast() {
    if (this.pending) {
      clearTimeout(this.pending);
      this.pending = null;
    }
    this.emit(null, { type: 'state', state: this.publicState() });
  }

  publicSpectators() {
    return this.specOrder.map(id => {
      const s = this.spectators[id];
      return { id, name: s.name, emoji: s.emoji, level: s.level, frame: s.frame, fx: s.fx, title: s.title, connected: s.connected };
    });
  }

  filledCount(id) {
    const a = this.answers[id] || {};
    let n = 0;
    for (const c of this.cats) if (isWord(a[c])) n++;
    return n;
  }

  publicPlayers() {
    return this.order.map(id => {
      const p = this.players[id];
      return {
        id,
        bot: p.bot,
        name: p.name,
        emoji: p.emoji,
        level: p.level,
        frame: p.frame,
        fx: p.fx,
        title: p.title,
        score: p.score,
        connected: p.connected,
        active: p.active,
        isHost: id === this.hostId,
        filled: this.phase === 'playing' || this.phase === 'collecting' ? this.filledCount(id) : 0,
        ready: this.review ? this.review.ready.includes(id) : false
      };
    });
  }

  doubledCat(pid) {
    return (this.used[pid] && this.used[pid].double) || null;
  }

  publicReview() {
    if (!this.review) return null;
    const voters = this.activeIds();
    return {
      ready: this.review.ready,
      cats: this.cats.map(cat => ({
        cat,
        entries: this.participants()
          .map(pid => {
            const e = this.review.cats[cat][pid];
            if (!e) return null;
            return {
              pid,
              text: e.text,
              status: e.status,
              dict: e.dict,
              online: !!e.online,
              checking: !!e.checking,
              autoBad: !!e.autoBad,
              approved: !!e.approved,
              via: e.online ? e.via || '' : '',
              shield: !!e.shield,
              dbl: this.doubledCat(pid) === cat,
              disputes: e.disputes,
              rejected: this.isRejected(e, pid, voters)
            };
          })
          .filter(Boolean)
      }))
    };
  }

  publicState() {
    const t = this.now();
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      isPublic: this.isPublic,
      locked: this.locked,
      hasBots: this.hasBots(),
      settings: this.settings,
      round: this.round,
      totalRounds: this.settings.rounds,
      letter: this.letter,
      cats: this.cats,
      players: this.publicPlayers(),
      spectators: this.publicSpectators(),
      allowSpectators: this.allowsSpectators(),
      maxPlayers: this.isPublic ? MAX_PLAYERS : this.settings.maxPlayers,
      rerollVotes: this.letterVotes,
      rerollOpen: this.rerollOpen(),
      rerollLeft: this.rerollsLeft(),
      doneIds: this.phase === 'playing' ? this.doneVotes : [],
      doneNeed: this.phase === 'playing' ? this.voters().length : 0,
      remaining: this.endsAt ? Math.max(0, this.endsAt - t) : null,
      phaseTotal: this.phaseTotal,
      autoStart: this.autoStartAt ? Math.max(0, this.autoStartAt - t) : null,
      searchLeft: this.isPublic && this.phase === 'lobby' && this.soloSince ? Math.max(0, this.soloSince + this.soloWaitMs - t) : null,
      review: this.phase === 'review' ? this.publicReview() : null,
      results: this.phase === 'results' || this.phase === 'final' ? this.lastResult : null,
      history: this.history,
      awards: this.phase === 'final' ? this.awards : null,
      rewards: this.phase === 'final' ? this.rewards : null
    };
  }

  isRejected(entry, ownerId, voters) {
    if (entry.status !== 'ok') return false;
    if (entry.approved) return false;
    if (entry.autoBad) return true;
    if (entry.shield) return false;
    const eligible = voters.filter(v => v !== ownerId).length;
    if (eligible === 0) return false;
    const count = entry.disputes.filter(d => d !== ownerId && voters.includes(d)).length;
    if (entry.dict) return count >= eligible;
    return count * 2 > eligible;
  }

  handle(pid, msg) {
    if (!msg || typeof msg.type !== 'string') return;
    const spec = this.spectators[pid];
    if (spec && !this.players[pid]) return this.handleSpectator(pid, spec, msg);
    const p = this.players[pid];
    if (!p) return;
    p.lastSeen = this.now();
    const isHost = pid === this.hostId;
    switch (msg.type) {
      case 'settings':
        if (isHost && this.phase === 'lobby' && !this.locked) {
          this.settings = sanitizeSettings(msg.settings || {}, this.settings, this.order.length);
          this.broadcast();
        } else if (this.phase === 'lobby') {
          this.broadcast();
        }
        break;
      case 'rerollLetter':
        this.onReroll(pid, msg);
        break;
      case 'done':
        this.onDone(pid, msg);
        break;
      case 'addBot':
        if (isHost && this.phase === 'lobby' && !this.isPublic && this.order.length < this.settings.maxPlayers) this.addBot(msg.level);
        break;
      case 'removeBot':
        if (isHost && this.phase === 'lobby' && this.players[msg.target] && this.players[msg.target].bot) this.removePlayer(msg.target);
        break;
      case 'start':
        if (isHost && this.phase === 'lobby' && this.activeIds().length + this.botIds().length >= 2) this.startGame();
        break;
      case 'answers':
        this.onAnswers(pid, msg);
        break;
      case 'useItem':
        this.onUseItem(pid, msg);
        break;
      case 'forceEnd':
        if (isHost && this.allowForceEnd && this.phase === 'playing') this.endRound();
        break;
      case 'vote':
        this.onVote(pid, msg);
        break;
      case 'approve':
        if (isHost) this.onApprove(msg);
        break;
      case 'ready':
        this.onReady(pid, msg);
        break;
      case 'skipReview':
        if (isHost && this.phase === 'review') this.finishReview();
        break;
      case 'next':
        if (isHost && this.phase === 'results') this.next();
        break;
      case 'finish':
        if (isHost && this.phase === 'results') this.toFinal();
        break;
      case 'again':
        if (isHost && this.phase === 'final') this.backToLobby();
        break;
      case 'kick':
        if (isHost && msg.target && this.spectators[msg.target]) {
          this.send(msg.target, { type: 'kicked' });
          this.removeSpectator(msg.target);
        } else if (isHost && msg.target && msg.target !== pid && this.players[msg.target] && !this.players[msg.target].bot) {
          this.send(msg.target, { type: 'kicked' });
          this.removePlayer(msg.target);
        }
        break;
      case 'chat': {
        const text = String(msg.text || '').trim().slice(0, 200);
        if (!text) break;
        const entry = { from: pid, name: p.name, emoji: p.emoji, text, ts: this.now() };
        this.chatLog.push(entry);
        if (this.chatLog.length > 60) this.chatLog.shift();
        this.send(null, { type: 'chat', entry });
        break;
      }
      case 'react': {
        const e = Array.from(String(msg.emoji || '')).slice(0, 2).join('');
        if (e) this.send(null, { type: 'react', from: pid, emoji: e });
        break;
      }
    }
  }

  leave(pid) {
    if (this.spectators[pid] && !this.players[pid]) return this.removeSpectator(pid);
    if (!this.players[pid]) return;
    if (this.phase === 'lobby' || this.phase === 'final') this.removePlayer(pid);
    else this.setConnected(pid, false);
  }

  addBot(level) {
    const lv = BOT_LEVELS[level] ? level : 'medium';
    const usedNames = this.botIds().map(id => this.players[id].name);
    const free = BOT_NAMES.filter(n => !usedNames.includes(n));
    const name = free.length ? free[Math.floor(Math.random() * free.length)] : 'בוט ' + (this.botSeq + 1);
    this.botSeq += 1;
    const lvl = lv === 'easy' ? 1 + Math.floor(Math.random() * 3) : lv === 'medium' ? 4 + Math.floor(Math.random() * 4) : 9 + Math.floor(Math.random() * 6);
    return this.addPlayer('bot' + this.botSeq + '_' + Math.floor(Math.random() * 1000), { name, emoji: '🤖', level: lvl }, { bot: true, level: lv });
  }

  clearBotTimers() {
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers = [];
  }

  scheduleBots() {
    this.clearBotTimers();
    const total = this.settings.roundTime * 1000;
    for (const id of this.botIds()) {
      const bot = this.players[id];
      if (!bot.active) continue;
      const skill = BOT_LEVELS[bot.botLevel] || 0.75;
      this.answers[id] = {};
      for (const cat of this.cats) {
        if (Math.random() > skill) continue;
        let word = pickWord(cat, this.letter);
        if (!word) continue;
        if (Math.random() < (1 - skill) * 0.25) word = 'ז' + word;
        const delay = total * (0.12 + Math.random() * 0.7);
        this.botTimers.push(
          setTimeout(() => {
            if (this.phase !== 'playing' && this.phase !== 'collecting') return;
            if (!this.answers[id]) this.answers[id] = {};
            this.answers[id][cat] = word;
            this.scheduleBroadcast(800);
          }, delay)
        );
      }
    }
  }

  startGame() {
    this.settings = sanitizeSettings(this.settings, this.settings);
    for (const id of this.order) {
      this.players[id].score = 0;
      this.players[id].stats = { unique: 0, valid: 0, rejected: 0, best: 0 };
    }
    this.history = [];
    this.round = 0;
    this.usedLetters = [];
    this.awards = null;
    this.lastResult = null;
    this.rewards = null;
    this.autoStartAt = null;
    this.startRound();
  }

  pickLetter() {
    let pool = LETTERS.filter(l => !this.usedLetters.includes(l));
    if (!this.settings.hardLetters) pool = pool.filter(l => !HARD_LETTERS.includes(l));
    if (!pool.length) {
      this.usedLetters = [];
      pool = LETTERS.filter(l => this.settings.hardLetters || !HARD_LETTERS.includes(l));
    }
    const letter = pool[Math.floor(Math.random() * pool.length)];
    this.usedLetters.push(letter);
    return letter;
  }

  rerollsLeft() {
    const max = this.isPublic ? 1 : this.settings.rerollCount === undefined ? 1 : this.settings.rerollCount;
    return Math.max(0, max - this.rerollsUsed);
  }

  rerollOpen() {
    if (this.rerollsLeft() <= 0) return false;
    if (this.phase === 'countdown') return true;
    return this.phase === 'playing' && this.now() - this.playStart <= 30000;
  }

  voters() {
    return this.order.filter(id => !this.players[id].bot && this.players[id].active && this.players[id].connected);
  }

  onReroll(pid, msg) {
    if (!this.rerollOpen()) return;
    const p = this.players[pid];
    if (!p || p.bot || !p.active) return;
    const on = msg.on !== false;
    const has = this.letterVotes.includes(pid);
    if (on && !has) this.letterVotes.push(pid);
    else if (!on && has) this.letterVotes = this.letterVotes.filter(x => x !== pid);
    else return;
    const voters = this.voters();
    const count = this.letterVotes.filter(x => voters.includes(x)).length;
    if (voters.length && count * 2 > voters.length) this.rerollLetter();
    else this.broadcast();
  }

  doneCount() {
    const voters = this.voters();
    return { have: this.doneVotes.filter(x => voters.includes(x)).length, need: voters.length };
  }

  onDone(pid, msg) {
    if (this.phase !== 'playing') return;
    const p = this.players[pid];
    if (!p || p.bot || !p.active) return;
    const on = msg.on !== false;
    const has = this.doneVotes.includes(pid);
    if (on && !has) this.doneVotes.push(pid);
    else if (!on && has) this.doneVotes = this.doneVotes.filter(x => x !== pid);
    else return;
    this.checkAllDone();
    if (this.phase === 'playing') this.broadcast();
  }

  checkAllDone() {
    if (this.phase !== 'playing') return;
    const { have, need } = this.doneCount();
    if (need > 0 && have >= need) this.endRound();
  }

  rerollLetter() {
    const old = this.letter;
    let next = this.pickLetter();
    let guard = 0;
    while (next === old && guard < 20) {
      next = this.pickLetter();
      guard += 1;
    }
    this.letter = next;
    this.rerollsUsed += 1;
    this.letterVotes = [];
    this.doneVotes = [];
    this.answers = {};
    this.used = {};
    this.clearBotTimers();
    this.phase = 'countdown';
    this.phaseTotal = 5000;
    this.endsAt = this.now() + 5000;
    this.send(null, { type: 'toast', text: '🎲 הרוב בחר להגריל אות מחדש' });
    this.broadcast();
  }

  startRound() {
    this.round += 1;
    this.letter = this.pickLetter();
    this.letterVotes = [];
    this.doneVotes = [];
    this.rerollsUsed = 0;
    this.cats = this.settings.categories.slice();
    this.answers = {};
    this.used = {};
    this.review = null;
    this.clearBotTimers();
    for (const id of this.order) this.players[id].active = this.players[id].connected;
    this.phase = 'countdown';
    this.phaseTotal = 5000;
    this.endsAt = this.now() + 5000;
    this.broadcast();
  }

  onAnswers(pid, msg) {
    if (this.phase !== 'playing' && this.phase !== 'collecting') return;
    if (!this.players[pid].active || this.players[pid].bot || msg.round !== this.round) return;
    const incoming = msg.answers && typeof msg.answers === 'object' ? msg.answers : {};
    const mine = {};
    for (const c of this.cats) mine[c] = String(incoming[c] || '').slice(0, MAX_ANSWER);
    const old = this.answers[pid];
    if (old && this.cats.every(c => !clean(mine[c])) && this.cats.some(c => clean(old[c]))) return;
    this.answers[pid] = mine;
    if (this.phase === 'playing') this.scheduleBroadcast(1200);
  }

  onUseItem(pid, msg) {
    const p = this.players[pid];
    if (!p || p.bot || !p.active) return;
    const item = msg.item;
    const cat = msg.cat;
    if (!['double', 'shield', 'hint'].includes(item)) return;
    const u = (this.used[pid] = this.used[pid] || { double: null, shield: null, hints: 0 });
    if (item === 'hint') {
      if (this.phase !== 'playing' || !this.cats.includes(cat) || u.hints >= ITEM_LIMITS.hint) return;
      const text = hintFor(cat, this.letter);
      if (!text) return this.send(pid, { type: 'notice', text: 'אין רמז זמין לקטגוריה הזאת' });
      if (!this.hooks.consume(pid, 'hint')) return this.send(pid, { type: 'notice', text: 'אין לך רמזים. אפשר לקנות בחנות' });
      u.hints += 1;
      this.send(pid, { type: 'hint', cat, text });
    } else if (item === 'double') {
      if (this.phase !== 'playing' || !this.cats.includes(cat) || u.double) return;
      if (!this.hooks.consume(pid, 'double')) return this.send(pid, { type: 'notice', text: 'אין לך כפולים. אפשר לקנות בחנות' });
      u.double = cat;
      this.send(pid, { type: 'itemUsed', item: 'double', cat });
    } else if (item === 'shield') {
      if (this.phase !== 'review' || !this.review.cats[cat] || u.shield) return;
      const e = this.review.cats[cat][pid];
      if (!e || e.status !== 'ok') return;
      if (!this.hooks.consume(pid, 'shield')) return this.send(pid, { type: 'notice', text: 'אין לך מגנים. אפשר לקנות בחנות' });
      u.shield = cat;
      e.shield = true;
      this.send(pid, { type: 'itemUsed', item: 'shield', cat });
      this.broadcast();
    }
  }

  endRound() {
    if (this.phase !== 'playing') return;
    this.clearBotTimers();
    this.phase = 'collecting';
    this.phaseTotal = 1400;
    this.endsAt = this.now() + 1400;
    this.broadcast();
  }

  buildReview() {
    const cats = {};
    const toCheck = [];
    for (const cat of this.cats) {
      cats[cat] = {};
      for (const pid of this.participants()) {
        const raw = (this.answers[pid] || {})[cat];
        const e = classify(raw, this.letter, cat);
        e.disputes = [];
        e.shield = false;
        e.online = false;
        e.autoBad = false;
        e.checking = false;
        if (e.status === 'ok' && !e.dict && !this.players[pid].bot && dictKeyOf(cat)) {
          e.checking = true;
          toCheck.push({ cat, pid, e });
        }
        cats[cat][pid] = e;
      }
    }
    const review = { cats, ready: this.botIds().filter(id => this.players[id].active), pending: toCheck.length };
    this.review = review;
    if (!toCheck.length) this.botVotes();
    this.phase = 'review';
    this.phaseTotal = this.settings.reviewTime * 1000;
    this.endsAt = this.now() + this.phaseTotal;
    this.broadcast();
    if (toCheck.length) this.runChecks(review, toCheck);
    else this.checkAllReady();
  }

  runChecks(review, list) {
    let left = list.length;
    const done = () => {
      left -= 1;
      review.pending = left;
      if (left > 0) return;
      if (this.review !== review || this.phase !== 'review') return;
      this.botVotes();
      this.broadcast();
      this.checkAllReady();
    };
    for (const item of list) {
      let settled = false;
      const finish = res => {
        if (settled) return;
        settled = true;
        item.e.checking = false;
        if (res && res.ok === true && this.review === review) {
          item.e.dict = true;
          item.e.online = true;
          item.e.via = res.label || '';
        } else if (res && res.ok === false && this.review === review && this.settings.autoReject !== false) {
          item.e.autoBad = true;
        }
        if (this.review === review && this.phase === 'review') this.scheduleBroadcast();
        done();
      };
      const timer = setTimeout(() => finish(null), CHECK_TIMEOUT);
      Promise.resolve()
        .then(() => this.hooks.verify(item.cat, item.e.text))
        .then(finish, () => finish(null))
        .finally(() => clearTimeout(timer));
    }
  }

  botVotes() {
    const bots = this.botIds().filter(id => this.players[id].active);
    if (!bots.length) return;
    for (const cat of this.cats) {
      for (const pid of Object.keys(this.review.cats[cat])) {
        const e = this.review.cats[cat][pid];
        if (e.status !== 'ok' || e.dict || this.players[pid].bot) continue;
        for (const b of bots) if (Math.random() < 0.6) e.disputes.push(b);
      }
    }
  }

  onVote(pid, msg) {
    if (this.phase !== 'review' || !this.players[pid].active) return;
    const cat = msg.cat;
    const target = msg.target;
    if (!this.review.cats[cat] || !this.review.cats[cat][target] || target === pid) return;
    const e = this.review.cats[cat][target];
    if (e.status !== 'ok') return;
    const idx = e.disputes.indexOf(pid);
    if (msg.on && idx === -1) e.disputes.push(pid);
    if (!msg.on && idx !== -1) e.disputes.splice(idx, 1);
    this.scheduleBroadcast();
  }

  onApprove(msg) {
    if (this.phase !== 'review' || !this.review) return;
    const row = this.review.cats[msg.cat];
    const e = row && row[msg.target];
    if (!e || e.status !== 'ok') return;
    if (msg.on === false) e.approved = false;
    else if (e.autoBad) e.approved = true;
    else return;
    this.broadcast();
  }

  onReady(pid, msg) {
    if (this.phase !== 'review' || !this.players[pid].active) return;
    const idx = this.review.ready.indexOf(pid);
    const on = msg.on !== false;
    if (on && idx === -1) this.review.ready.push(pid);
    if (!on && idx !== -1) this.review.ready.splice(idx, 1);
    this.broadcast();
    this.checkAllReady();
  }

  checkAllReady() {
    if (this.phase !== 'review') return;
    if (this.review && this.review.pending > 0) return;
    const active = this.activeIds();
    if (active.length === 0 || active.every(id => this.review.ready.includes(id))) this.finishReview();
  }

  finishReview() {
    if (this.phase !== 'review') return;
    const voters = this.activeIds();
    const parts = this.participants();
    const detail = {};
    const roundScore = {};
    for (const pid of parts) {
      detail[pid] = {};
      roundScore[pid] = 0;
    }
    for (const cat of this.cats) {
      const entries = parts.map(pid => ({ pid, e: this.review.cats[cat][pid] }));
      const valid = entries.filter(x => x.e.status === 'ok' && !this.isRejected(x.e, x.pid, voters));
      const groups = {};
      for (const x of valid) groups[x.e.norm] = (groups[x.e.norm] || 0) + 1;
      for (const x of entries) {
        let kind;
        let pts = 0;
        const dbl = this.doubledCat(x.pid) === cat;
        if (x.e.status === 'empty') kind = 'empty';
        else if (x.e.status === 'badletter') kind = 'badletter';
        else if (this.isRejected(x.e, x.pid, voters)) kind = 'rejected';
        else if (groups[x.e.norm] === 1) {
          kind = 'unique';
          pts = SCORE.unique;
        } else {
          kind = 'shared';
          pts = SCORE.shared;
        }
        if (dbl && pts > 0) pts *= 2;
        detail[x.pid][cat] = { text: x.e.text, pts, kind, dict: x.e.dict, dbl: dbl && pts > 0, shield: x.e.shield, auto: !!x.e.autoBad && !x.e.approved };
        roundScore[x.pid] += pts;
        const st = this.players[x.pid].stats;
        if (pts > 0) st.valid += 1;
        if (kind === 'unique') st.unique += 1;
        if (kind === 'rejected') st.rejected += 1;
      }
    }
    for (const pid of parts) {
      this.players[pid].score += roundScore[pid];
      const st = this.players[pid].stats;
      if (roundScore[pid] > st.best) st.best = roundScore[pid];
    }
    this.lastResult = {
      round: this.round,
      letter: this.letter,
      cats: this.cats.slice(),
      detail,
      scores: roundScore
    };
    this.history.push({ round: this.round, letter: this.letter, scores: roundScore });
    this.phase = 'results';
    this.endsAt = null;
    this.phaseTotal = 0;
    this.broadcast();
  }

  next() {
    if (this.round >= this.settings.rounds) this.toFinal();
    else this.startRound();
  }

  ranking() {
    const ids = this.order.filter(id => this.players[id].stats.valid > 0 || this.players[id].active);
    const sorted = ids.slice().sort((a, b) => this.players[b].score - this.players[a].score);
    let rank = 0;
    let last = null;
    return sorted.map((id, i) => {
      if (this.players[id].score !== last) {
        rank = i + 1;
        last = this.players[id].score;
      }
      return { id, rank };
    });
  }

  toFinal() {
    this.clearBotTimers();
    const ids = this.order.filter(id => this.players[id].stats.valid > 0 || this.players[id].active);
    const best = fn => {
      let top = null;
      let val = 0;
      for (const id of ids) {
        if (this.players[id].bot) continue;
        const v = fn(this.players[id]);
        if (v > val) {
          val = v;
          top = id;
        }
      }
      return top ? { pid: top, value: val } : null;
    };
    this.awards = {
      creative: best(p => p.stats.unique),
      accurate: best(p => p.stats.valid),
      bestRound: best(p => p.stats.best)
    };
    this.phase = 'final';
    this.endsAt = null;
    const ranks = this.ranking();
    const humans = ranks.filter(r => !this.players[r.id].bot);
    const info = {
      rounds: this.round,
      isPublic: this.isPublic,
      hasBots: this.hasBots(),
      humans: humans.length,
      players: humans.map(r => ({
        id: r.id,
        rank: r.rank,
        score: this.players[r.id].score,
        unique: this.players[r.id].stats.unique,
        valid: this.players[r.id].stats.valid,
        best: this.players[r.id].stats.best,
        winner: r.rank === 1 && this.players[r.id].score > 0 && ranks.length > 1,
        beatBots: r.rank === 1 && this.hasBots() && this.players[r.id].score > 0
      }))
    };
    try {
      this.rewards = this.hooks.onFinish(info) || {};
    } catch (e) {
      this.rewards = {};
    }
    this.broadcast();
  }

  backToLobby() {
    this.clearBotTimers();
    this.phase = 'lobby';
    this.round = 0;
    this.letter = '';
    this.cats = [];
    this.answers = {};
    this.used = {};
    this.review = null;
    this.lastResult = null;
    this.endsAt = null;
    this.awards = null;
    this.rewards = null;
    this.history = [];
    this.autoStartAt = null;
    for (const id of this.order.slice()) {
      const p = this.players[id];
      if (p.bot && this.isPublic) {
        this.removePlayer(id);
        continue;
      }
      if (!p.bot && !p.connected) {
        this.removePlayer(id);
        continue;
      }
      p.score = 0;
      p.active = true;
      p.stats = { unique: 0, valid: 0, rejected: 0, best: 0 };
    }
    this.broadcast();
  }

  tick() {
    const t = this.now();
    if (this.phase === 'countdown' && t >= this.endsAt) {
      this.phase = 'playing';
      this.playStart = t;
      this.phaseTotal = this.settings.roundTime * 1000;
      this.endsAt = t + this.phaseTotal;
      this.scheduleBots();
      this.broadcast();
    } else if (this.phase === 'playing' && t >= this.endsAt) {
      this.endRound();
    } else if (this.phase === 'playing') {
      this.checkAllDone();
    } else if (this.phase === 'collecting' && t >= this.endsAt) {
      this.buildReview();
    } else if (this.phase === 'review' && t >= this.endsAt) {
      this.finishReview();
    }
    for (const id of this.specOrder.slice()) {
      const sp = this.spectators[id];
      if (sp && !sp.connected && t - sp.lastSeen > 30000) this.removeSpectator(id);
    }
    if (this.phase === 'lobby' || this.phase === 'final') {
      for (const id of this.humanIds()) {
        const q = this.players[id];
        if (!q.connected && t - q.lastSeen > 20000) this.removePlayer(id);
      }
    }
    const host = this.players[this.hostId];
    if (!host || (!host.connected && t - host.lastSeen > 15000)) {
      if (this.pickNewHost()) this.broadcast();
    }
    if (this.phase === 'lobby' && this.isPublic) {
      const humans = this.humanIds().filter(id => this.players[id].connected).length;
      const ready = humans >= 2 || (humans >= 1 && this.hasBots());
      if (ready && !this.autoStartAt) {
        this.autoStartAt = t + (humans >= 2 ? 20000 : 6000);
        this.soloSince = null;
        this.broadcast();
      } else if (!ready && this.autoStartAt) {
        this.autoStartAt = null;
        this.broadcast();
      } else if (this.autoStartAt && t >= this.autoStartAt) {
        this.startGame();
      } else if (humans === 1 && !this.hasBots()) {
        if (!this.soloSince) {
          this.soloSince = t;
          this.broadcast();
        } else if (t - this.soloSince > this.soloWaitMs) {
          this.addBot('medium');
          this.addBot('medium');
          this.soloSince = null;
        }
      }
    }
    if ((this.phase === 'playing' || this.phase === 'review' || (this.phase === 'lobby' && this.autoStartAt)) && t - this.lastSync > 5000) {
      this.lastSync = t;
      this.broadcast();
    }
  }
}
