import { Host } from './game.js';

const PREFIX = 'eretzir-v1-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newCode() {
  let c = '';
  for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return c;
}

export function normalizeCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').slice(0, 5);
}

export function newToken() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}

function peerOptions() {
  const cfg = window.PEER_CONFIG || {};
  const opts = { debug: 0 };
  for (const k of ['host', 'port', 'path', 'secure', 'key', 'config']) if (cfg[k] !== undefined) opts[k] = cfg[k];
  return opts;
}

function wait(ms) {
  return new Promise(r => setTimeout(r, ms));
}

export class HostSession {
  constructor(code, profile, token, saved) {
    this.code = code;
    this.profile = profile;
    this.selfId = token;
    this.isHost = true;
    this.saved = saved || null;
    this.handlers = {};
    this.conns = {};
    this.connToPid = new Map();
    this.peer = null;
    this.closed = false;
  }

  on(type, fn) {
    this.handlers[type] = fn;
  }

  fire(type, data) {
    if (this.handlers[type]) this.handlers[type](data);
  }

  async open(retries) {
    const maxTries = retries || 1;
    for (let i = 0; i < maxTries; i++) {
      try {
        await this.openOnce();
        return;
      } catch (err) {
        if (this.closed) throw err;
        if (err && err.type === 'unavailable-id' && i < maxTries - 1) {
          await wait(3000);
          continue;
        }
        throw err;
      }
    }
  }

  openOnce() {
    return new Promise((resolve, reject) => {
      const peer = new Peer(PREFIX + this.code, peerOptions());
      this.peer = peer;
      let opened = false;
      peer.on('open', () => {
        opened = true;
        this.game = new Host(this.code, (pid, msg) => this.emit(pid, msg), this.saved);
        const res = this.game.addPlayer(this.selfId, this.profile, true);
        if (this.saved) this.game.hostId = this.selfId;
        if (!res.ok) {
          reject({ type: 'full' });
          return;
        }
        this.game.broadcast();
        resolve();
      });
      peer.on('connection', conn => this.onConnection(conn));
      peer.on('disconnected', () => {
        if (!this.closed && !peer.destroyed) {
          setTimeout(() => {
            try {
              peer.reconnect();
            } catch (e) {
              return;
            }
          }, 1500);
        }
      });
      peer.on('error', err => {
        if (!opened) {
          peer.destroy();
          reject(err);
        } else {
          this.fire('neterror', err);
        }
      });
    });
  }

  onConnection(conn) {
    conn.on('data', msg => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'hello') {
        const token = String(msg.token || '');
        if (!/^[a-f0-9]{24}$/.test(token)) return;
        const res = this.game.addPlayer(token, msg.profile, false);
        if (!res.ok) {
          conn.send({ type: 'error', code: res.code });
          setTimeout(() => conn.close(), 300);
          return;
        }
        const old = this.conns[token];
        if (old && old !== conn) {
          this.connToPid.delete(old);
          try {
            old.close();
          } catch (e) {
            old.removeAllListeners && old.removeAllListeners();
          }
        }
        this.conns[token] = conn;
        this.connToPid.set(conn, token);
        conn.send({ type: 'welcome', selfId: token, chat: this.game.chatLog });
        conn.send({ type: 'state', state: this.game.publicState() });
        return;
      }
      const pid = this.connToPid.get(conn);
      if (pid) this.game.handle(pid, msg);
    });
    const drop = () => {
      const pid = this.connToPid.get(conn);
      if (!pid) return;
      this.connToPid.delete(conn);
      if (this.conns[pid] === conn) {
        delete this.conns[pid];
        this.game.disconnect(pid);
      }
    };
    conn.on('close', drop);
    conn.on('error', drop);
  }

  emit(pid, msg) {
    if (pid === null) {
      for (const id of Object.keys(this.conns)) this.safeSend(this.conns[id], msg);
      this.fire('message', msg);
    } else if (pid === this.selfId) {
      this.fire('message', msg);
    } else if (this.conns[pid]) {
      this.safeSend(this.conns[pid], msg);
    }
  }

  safeSend(conn, msg) {
    try {
      if (conn.open) conn.send(msg);
    } catch (e) {
      return;
    }
  }

  send(msg) {
    if (msg.type === 'ping') return;
    this.game.handle(this.selfId, msg);
  }

  kick(pid) {
    const conn = this.conns[pid];
    if (conn) setTimeout(() => {
      try {
        conn.close();
      } catch (e) {
        return;
      }
    }, 400);
  }

  close() {
    this.closed = true;
    if (this.game) {
      for (const id of Object.keys(this.conns)) this.safeSend(this.conns[id], { type: 'hostLeft' });
      this.game.destroy();
    }
    setTimeout(() => {
      try {
        this.peer.destroy();
      } catch (e) {
        return;
      }
    }, 300);
  }
}

export class ClientSession {
  constructor(code, profile, token) {
    this.code = code;
    this.profile = profile;
    this.selfId = token;
    this.isHost = false;
    this.handlers = {};
    this.peer = null;
    this.conn = null;
    this.closed = false;
    this.lastMsg = 0;
    this.connected = false;
    this.everWelcomed = false;
    this.reconnecting = false;
  }

  on(type, fn) {
    this.handlers[type] = fn;
  }

  fire(type, data) {
    if (this.handlers[type]) this.handlers[type](data);
  }

  open() {
    return new Promise((resolve, reject) => {
      const peer = new Peer(peerOptions());
      this.peer = peer;
      let settled = false;
      const fail = err => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      peer.on('open', () => {
        this.connectConn(
          () => {
            if (settled) return;
            settled = true;
            resolve();
          },
          fail
        );
      });
      peer.on('error', err => {
        if (!settled) {
          fail(err);
        }
      });
      peer.on('disconnected', () => {
        if (!this.closed && !peer.destroyed) {
          setTimeout(() => {
            try {
              peer.reconnect();
            } catch (e) {
              return;
            }
          }, 1500);
        }
      });
      this.heartbeat = setInterval(() => this.beat(), 4000);
      this.watchdog = setInterval(() => this.check(), 3000);
    });
  }

  connectConn(onWelcome, onFail) {
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
    this.conn = conn;
    let timer = setTimeout(() => {
      onFail({ type: 'timeout' });
      try {
        conn.close();
      } catch (e) {
        return;
      }
    }, 15000);
    conn.on('open', () => {
      conn.send({ type: 'hello', token: this.selfId, profile: this.profile });
    });
    conn.on('data', msg => {
      this.lastMsg = Date.now();
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'welcome') {
        clearTimeout(timer);
        this.connected = true;
        this.reconnecting = false;
        this.everWelcomed = true;
        this.fire('connected', msg);
        onWelcome();
        return;
      }
      if (msg.type === 'error') {
        clearTimeout(timer);
        onFail({ type: msg.code || 'error' });
        return;
      }
      if (msg.type === 'pong') return;
      this.fire('message', msg);
    });
    const lost = () => {
      clearTimeout(timer);
      if (this.conn !== conn) return;
      if (this.connected) {
        this.connected = false;
        this.fire('lost');
      }
      if (!this.closed) this.scheduleReconnect();
    };
    conn.on('close', lost);
    conn.on('error', lost);
  }

  scheduleReconnect() {
    if (this.reconnecting || this.closed || !this.everWelcomed) return;
    this.reconnecting = true;
    const startedAt = Date.now();
    const attempt = () => {
      if (this.closed) return;
      if (Date.now() - startedAt > 90000) {
        this.reconnecting = false;
        this.fire('hostGone');
        return;
      }
      if (this.connected) return;
      if (!this.peer || this.peer.destroyed || this.peer.disconnected) {
        setTimeout(attempt, 2000);
        return;
      }
      this.connectConn(
        () => {
          this.reconnecting = false;
        },
        () => {
          setTimeout(attempt, 3000);
        }
      );
    };
    setTimeout(attempt, 1500);
  }

  beat() {
    if (this.connected && this.conn && this.conn.open) {
      try {
        this.conn.send({ type: 'ping' });
      } catch (e) {
        return;
      }
    }
  }

  check() {
    if (this.connected && Date.now() - this.lastMsg > 20000) {
      this.connected = false;
      this.fire('lost');
      try {
        this.conn.close();
      } catch (e) {
        return;
      }
      this.scheduleReconnect();
    }
  }

  send(msg) {
    if (this.conn && this.conn.open && this.connected) {
      try {
        this.conn.send(msg);
      } catch (e) {
        return;
      }
    }
  }

  close() {
    this.closed = true;
    clearInterval(this.heartbeat);
    clearInterval(this.watchdog);
    try {
      this.send({ type: 'leave' });
    } catch (e) {
      return;
    }
    setTimeout(() => {
      try {
        this.peer.destroy();
      } catch (e) {
        return;
      }
    }, 300);
  }
}
