import { LETTERS, HARD_LETTERS, CATEGORIES, firstLetter, fold, clean, inDictionary } from './words.js';

export const MAX_PLAYERS = 12;
export const MAX_CATEGORIES = 12;
export const MAX_ANSWER = 40;

export const SCORE = { solo: 15, unique: 10, shared: 5, stop: 5 };

export function defaultSettings() {
  return {
    rounds: 5,
    roundTime: 90,
    stopGrace: 10,
    reviewTime: 45,
    categories: CATEGORIES.filter(c => c.def).map(c => c.id),
    customCategories: [],
    hardLetters: true,
    stopBonus: true,
    soloBonus: true
  };
}

export function sanitizeSettings(input, current) {
  const s = Object.assign({}, current);
  const num = (v, allowed, fallback) => (allowed.includes(Number(v)) ? Number(v) : fallback);
  s.rounds = num(input.rounds, [1, 2, 3, 4, 5, 6, 8, 10, 12, 15], s.rounds);
  s.roundTime = num(input.roundTime, [0, 30, 45, 60, 90, 120, 180, 240], s.roundTime);
  s.stopGrace = num(input.stopGrace, [5, 10, 15, 20], s.stopGrace);
  s.reviewTime = num(input.reviewTime, [20, 30, 45, 60, 90], s.reviewTime);
  s.hardLetters = !!input.hardLetters;
  s.stopBonus = !!input.stopBonus;
  s.soloBonus = !!input.soloBonus;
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

function cleanEmoji(e) {
  const s = String(e || '').trim();
  return Array.from(s).slice(0, 2).join('') || '🙂';
}

function classify(text, letter, category) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_ANSWER);
  if (!clean(t)) return { text: '', norm: '', status: 'empty', dict: false };
  const first = firstLetter(t);
  if (first !== letter) return { text: t, norm: fold(t), status: 'badletter', dict: false };
  return { text: t, norm: fold(t), status: 'ok', dict: inDictionary(category, t) };
}

export class Host {
  constructor(code, emit, saved) {
    this.code = code;
    this.emit = emit;
    this.pending = null;
    if (saved) {
      Object.assign(this, saved);
      this.code = code;
      this.emit = emit;
      this.pending = null;
      for (const id of Object.keys(this.players)) {
        this.players[id].connected = id === this.hostId;
        this.players[id].lastSeen = Date.now();
      }
    } else {
      this.phase = 'lobby';
      this.hostId = null;
      this.settings = defaultSettings();
      this.players = {};
      this.order = [];
      this.round = 0;
      this.letter = '';
      this.usedLetters = [];
      this.cats = [];
      this.answers = {};
      this.stopper = null;
      this.stopped = [];
      this.endsAt = null;
      this.phaseTotal = 0;
      this.review = null;
      this.lastResult = null;
      this.history = [];
      this.awards = null;
      this.chatLog = [];
      this.gamesPlayed = 0;
    }
    this.timer = setInterval(() => this.tick(), 250);
    this.lastSync = 0;
  }

  destroy() {
    clearInterval(this.timer);
    if (this.pending) clearTimeout(this.pending);
  }

  serialize() {
    const copy = {};
    for (const k of ['phase', 'hostId', 'settings', 'players', 'order', 'round', 'letter', 'usedLetters', 'cats', 'answers', 'stopper', 'stopped', 'endsAt', 'phaseTotal', 'review', 'lastResult', 'history', 'awards', 'chatLog', 'gamesPlayed']) {
      copy[k] = this[k];
    }
    return JSON.parse(JSON.stringify(copy));
  }

  now() {
    return Date.now();
  }

  activeIds() {
    return this.order.filter(id => this.players[id].active && this.players[id].connected);
  }

  participants() {
    return this.order.filter(id => this.players[id].active);
  }

  addPlayer(id, profile, isHost) {
    const existing = this.players[id];
    if (existing) {
      existing.connected = true;
      existing.lastSeen = this.now();
      if (profile && this.phase === 'lobby') {
        existing.name = cleanName(profile.name);
        existing.emoji = cleanEmoji(profile.emoji);
      }
      this.broadcast();
      return { ok: true, rejoined: true };
    }
    if (this.order.length >= MAX_PLAYERS) return { ok: false, code: 'full' };
    this.players[id] = {
      id,
      name: cleanName(profile && profile.name),
      emoji: cleanEmoji(profile && profile.emoji),
      score: 0,
      connected: true,
      active: this.phase === 'lobby' || this.phase === 'final',
      lastSeen: this.now(),
      stats: { stops: 0, unique: 0, valid: 0, rejected: 0, best: 0 }
    };
    this.order.push(id);
    if (isHost || !this.hostId) this.hostId = id;
    this.send(null, { type: 'toast', text: this.players[id].emoji + ' ' + this.players[id].name + ' הצטרף/ה' });
    this.broadcast();
    return { ok: true };
  }

  disconnect(id) {
    const p = this.players[id];
    if (!p) return;
    p.connected = false;
    this.send(null, { type: 'toast', text: p.emoji + ' ' + p.name + ' התנתק/ה' });
    if (this.phase === 'playing') this.checkAllStopped();
    if (this.phase === 'review') this.checkAllReady();
    this.broadcast();
  }

  removePlayer(id) {
    const p = this.players[id];
    if (!p) return;
    delete this.players[id];
    this.order = this.order.filter(x => x !== id);
    delete this.answers[id];
    this.send(null, { type: 'toast', text: p.emoji + ' ' + p.name + ' עזב/ה' });
    if (this.phase === 'review') this.checkAllReady();
    this.broadcast();
  }

  send(pid, msg) {
    this.emit(pid, msg);
  }

  scheduleBroadcast() {
    if (this.pending) return;
    this.pending = setTimeout(() => {
      this.pending = null;
      this.broadcast();
    }, 150);
  }

  broadcast() {
    if (this.pending) {
      clearTimeout(this.pending);
      this.pending = null;
    }
    this.emit(null, { type: 'state', state: this.publicState() });
  }

  filledCount(id) {
    const a = this.answers[id] || {};
    let n = 0;
    for (const c of this.cats) if (clean(a[c])) n++;
    return n;
  }

  publicPlayers() {
    return this.order.map(id => {
      const p = this.players[id];
      return {
        id,
        name: p.name,
        emoji: p.emoji,
        score: p.score,
        connected: p.connected,
        active: p.active,
        isHost: id === this.hostId,
        filled: this.phase === 'playing' || this.phase === 'collecting' ? this.filledCount(id) : 0,
        stopped: this.stopped.includes(id),
        ready: this.review ? this.review.ready.includes(id) : false,
        stats: p.stats
      };
    });
  }

  publicReview() {
    if (!this.review) return null;
    const voters = this.activeIds();
    return {
      ready: this.review.ready,
      cats: this.cats.map(cat => ({
        cat,
        entries: this.participants().map(pid => {
          const e = this.review.cats[cat][pid];
          if (!e) return null;
          return {
            pid,
            text: e.text,
            status: e.status,
            dict: e.dict,
            disputes: e.disputes,
            rejected: this.isRejected(e, pid, voters)
          };
        }).filter(Boolean)
      }))
    };
  }

  publicState() {
    const t = this.now();
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      settings: this.settings,
      round: this.round,
      totalRounds: this.settings.rounds,
      letter: this.letter,
      cats: this.cats,
      players: this.publicPlayers(),
      remaining: this.endsAt ? Math.max(0, this.endsAt - t) : null,
      phaseTotal: this.phaseTotal,
      stopper: this.stopper,
      review: this.phase === 'review' ? this.publicReview() : null,
      results: this.phase === 'results' || this.phase === 'final' ? this.lastResult : null,
      history: this.history,
      awards: this.phase === 'final' ? this.awards : null
    };
  }

  isRejected(entry, ownerId, voters) {
    if (entry.status !== 'ok') return false;
    const eligible = voters.filter(v => v !== ownerId).length;
    if (eligible === 0) return false;
    const count = entry.disputes.filter(d => d !== ownerId && voters.includes(d)).length;
    if (entry.dict) return count >= eligible;
    return count * 2 > eligible;
  }

  handle(pid, msg) {
    const p = this.players[pid];
    if (!p || !msg || typeof msg.type !== 'string') return;
    p.lastSeen = this.now();
    p.connected = true;
    const isHost = pid === this.hostId;
    switch (msg.type) {
      case 'ping':
        this.send(pid, { type: 'pong' });
        break;
      case 'profile':
        if (this.phase === 'lobby') {
          p.name = cleanName(msg.name);
          p.emoji = cleanEmoji(msg.emoji);
          this.broadcast();
        }
        break;
      case 'settings':
        if (isHost && this.phase === 'lobby') {
          this.settings = sanitizeSettings(msg.settings || {}, this.settings);
          this.broadcast();
        }
        break;
      case 'start':
        if (isHost && this.phase === 'lobby') this.startGame();
        break;
      case 'answers':
        this.onAnswers(pid, msg);
        break;
      case 'stop':
        this.onStop(pid, msg);
        break;
      case 'forceEnd':
        if (isHost && this.phase === 'playing') this.endRound();
        break;
      case 'vote':
        this.onVote(pid, msg);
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
      case 'toLobby':
        if (isHost && this.phase !== 'lobby') this.backToLobby();
        break;
      case 'kick':
        if (isHost && msg.target && msg.target !== pid && this.players[msg.target]) {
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
      case 'leave':
        if (this.phase === 'lobby') this.removePlayer(pid);
        else this.disconnect(pid);
        break;
    }
  }

  startGame() {
    this.settings = sanitizeSettings(this.settings, this.settings);
    for (const id of this.order) {
      this.players[id].score = 0;
      this.players[id].stats = { stops: 0, unique: 0, valid: 0, rejected: 0, best: 0 };
    }
    this.history = [];
    this.round = 0;
    this.usedLetters = [];
    this.awards = null;
    this.lastResult = null;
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

  startRound() {
    this.round += 1;
    this.letter = this.pickLetter();
    this.cats = this.settings.categories.slice();
    this.answers = {};
    this.stopper = null;
    this.stopped = [];
    this.review = null;
    for (const id of this.order) this.players[id].active = this.players[id].connected;
    this.phase = 'countdown';
    this.phaseTotal = 5000;
    this.endsAt = this.now() + 5000;
    this.broadcast();
  }

  onAnswers(pid, msg) {
    if (this.phase !== 'playing' && this.phase !== 'collecting') return;
    if (!this.players[pid].active || msg.round !== this.round) return;
    const incoming = msg.answers && typeof msg.answers === 'object' ? msg.answers : {};
    const mine = {};
    for (const c of this.cats) mine[c] = String(incoming[c] || '').slice(0, MAX_ANSWER);
    const old = this.answers[pid];
    if (old && this.cats.every(c => !clean(mine[c])) && this.cats.some(c => clean(old[c]))) return;
    this.answers[pid] = mine;
    if (this.phase === 'playing') this.scheduleBroadcast();
  }

  onStop(pid, msg) {
    if (this.phase !== 'playing' || !this.players[pid].active || msg.round !== this.round) return;
    if (msg.answers) this.onAnswers(pid, msg);
    if (this.filledCount(pid) < this.cats.length) return;
    if (!this.stopped.includes(pid)) this.stopped.push(pid);
    if (!this.stopper) {
      this.stopper = pid;
      const limit = this.now() + this.settings.stopGrace * 1000;
      if (!this.endsAt || limit < this.endsAt) {
        this.endsAt = limit;
        this.phaseTotal = this.settings.stopGrace * 1000;
      }
      this.send(null, { type: 'stopped', pid });
    }
    this.checkAllStopped();
    this.broadcast();
  }

  checkAllStopped() {
    if (this.phase !== 'playing') return;
    const active = this.activeIds();
    if (active.length && active.every(id => this.stopped.includes(id))) this.endRound();
  }

  endRound() {
    if (this.phase !== 'playing') return;
    this.phase = 'collecting';
    this.phaseTotal = 1400;
    this.endsAt = this.now() + 1400;
    this.broadcast();
  }

  buildReview() {
    const cats = {};
    for (const cat of this.cats) {
      cats[cat] = {};
      for (const pid of this.participants()) {
        const raw = (this.answers[pid] || {})[cat];
        const e = classify(raw, this.letter, cat);
        e.disputes = [];
        cats[cat][pid] = e;
      }
    }
    this.review = { cats, ready: [] };
    this.phase = 'review';
    this.phaseTotal = this.settings.reviewTime * 1000;
    this.endsAt = this.now() + this.phaseTotal;
    this.broadcast();
    this.checkAllReady();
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
    const { soloBonus } = this.settings;
    const validByPlayer = {};
    for (const pid of parts) validByPlayer[pid] = true;

    for (const cat of this.cats) {
      const entries = parts.map(pid => ({ pid, e: this.review.cats[cat][pid] }));
      const valid = entries.filter(x => x.e.status === 'ok' && !this.isRejected(x.e, x.pid, voters));
      const groups = {};
      for (const x of valid) groups[x.e.norm] = (groups[x.e.norm] || 0) + 1;
      for (const x of entries) {
        let kind;
        let pts = 0;
        if (x.e.status === 'empty') kind = 'empty';
        else if (x.e.status === 'badletter') kind = 'badletter';
        else if (this.isRejected(x.e, x.pid, voters)) kind = 'rejected';
        else {
          const g = groups[x.e.norm];
          if (valid.length === 1) {
            kind = 'solo';
            pts = soloBonus ? SCORE.solo : SCORE.unique;
          } else if (g === 1) {
            kind = 'unique';
            pts = SCORE.unique;
          } else {
            kind = 'shared';
            pts = SCORE.shared;
          }
        }
        if (pts === 0) validByPlayer[x.pid] = false;
        detail[x.pid][cat] = { text: x.e.text, pts, kind, dict: x.e.dict };
        roundScore[x.pid] += pts;
        const st = this.players[x.pid].stats;
        if (pts > 0) st.valid += 1;
        if (kind === 'solo' || kind === 'unique') st.unique += 1;
        if (kind === 'rejected') st.rejected += 1;
      }
    }

    const bonus = {};
    if (this.stopper && this.settings.stopBonus && validByPlayer[this.stopper] && this.players[this.stopper]) {
      bonus[this.stopper] = SCORE.stop;
      roundScore[this.stopper] += SCORE.stop;
    }
    if (this.stopper && this.players[this.stopper]) this.players[this.stopper].stats.stops += 1;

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
      scores: roundScore,
      bonus,
      stopper: this.stopper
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

  toFinal() {
    const ids = this.order.filter(id => this.players[id].stats.valid > 0 || this.players[id].active);
    const best = (fn) => {
      let top = null;
      let val = 0;
      for (const id of ids) {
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
      fast: best(p => p.stats.stops),
      accurate: best(p => p.stats.valid),
      bestRound: best(p => p.stats.best)
    };
    this.phase = 'final';
    this.endsAt = null;
    this.gamesPlayed += 1;
    this.broadcast();
  }

  backToLobby() {
    this.phase = 'lobby';
    this.round = 0;
    this.letter = '';
    this.cats = [];
    this.answers = {};
    this.stopper = null;
    this.stopped = [];
    this.review = null;
    this.lastResult = null;
    this.endsAt = null;
    this.awards = null;
    this.history = [];
    for (const id of this.order) {
      const p = this.players[id];
      p.score = 0;
      p.active = true;
      p.stats = { stops: 0, unique: 0, valid: 0, rejected: 0, best: 0 };
    }
    for (const id of this.order.slice()) {
      if (!this.players[id].connected) this.removePlayer(id);
    }
    this.broadcast();
  }

  tick() {
    const t = this.now();
    if (this.phase === 'countdown' && t >= this.endsAt) {
      this.phase = 'playing';
      const rt = this.settings.roundTime;
      this.phaseTotal = rt * 1000;
      this.endsAt = rt > 0 ? t + rt * 1000 : null;
      this.broadcast();
    } else if (this.phase === 'playing' && this.endsAt && t >= this.endsAt) {
      this.endRound();
    } else if (this.phase === 'collecting' && t >= this.endsAt) {
      this.buildReview();
    } else if (this.phase === 'review' && t >= this.endsAt) {
      this.finishReview();
    }
    for (const id of this.order) {
      const p = this.players[id];
      if (id !== this.hostId && p.connected && t - p.lastSeen > 20000) this.disconnect(id);
    }
    if (this.phase === 'lobby') {
      for (const id of this.order.slice()) {
        const p = this.players[id];
        if (id !== this.hostId && !p.connected && t - p.lastSeen > 120000) this.removePlayer(id);
      }
    }
    if ((this.phase === 'playing' || this.phase === 'review') && t - this.lastSync > 5000) {
      this.lastSync = t;
      this.broadcast();
    }
  }
}
