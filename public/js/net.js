import { app, auth } from './state.js';

export class Conn {
  constructor() {
    this.ws = null;
    this.handlers = {};
    this.authed = false;
    this.stopped = false;
    this.retry = 0;
    this.timer = null;
  }

  on(type, fn) {
    (this.handlers[type] = this.handlers[type] || []).push(fn);
  }

  emit(type, data) {
    for (const fn of this.handlers[type] || []) fn(data);
  }

  start() {
    this.stopped = false;
    this.open();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.pongTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch (e) {
        this.ws = null;
      }
    }
    this.ws = null;
    this.authed = false;
  }

  detach() {
    const old = this.ws;
    this.ws = null;
    this.authed = false;
    if (old) {
      old.onmessage = null;
      old.onclose = null;
      old.onopen = null;
      try {
        old.close();
      } catch (e) {
        this.ws = null;
      }
    }
  }

  reopen() {
    clearTimeout(this.pongTimer);
    this.detach();
    this.emit('close', {});
    clearTimeout(this.timer);
    this.retry = 0;
    this.open();
  }

  check() {
    if (this.stopped) return;
    const ws = this.ws;
    if (!ws || ws.readyState > 1) {
      clearTimeout(this.timer);
      this.retry = 0;
      this.detach();
      return this.open();
    }
    if (ws.readyState === 1 && this.authed) {
      clearTimeout(this.pongTimer);
      this.pongTimer = setTimeout(() => this.reopen(), 2500);
      try {
        ws.send('{"type":"ping"}');
      } catch (e) {
        this.reopen();
      }
    }
  }

  open() {
    const a = auth.get();
    if (!a || !a.token) return;
    if (this.ws) this.detach();
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let ws;
    try {
      ws = new WebSocket(proto + '://' + location.host + '/ws');
    } catch (e) {
      return this.schedule();
    }
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token: a.token }));
    };
    ws.onmessage = ev => {
      if (this.ws !== ws) return;
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch (e) {
        return;
      }
      if (msg.type === 'pong') {
        clearTimeout(this.pongTimer);
        return;
      }
      if (msg.type === 'hello') {
        this.authed = true;
        this.retry = 0;
      }
      if (msg.type === 'authFail' || msg.type === 'banned' || msg.type === 'replaced') this.stopped = true;
      this.emit(msg.type, msg);
    };
    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null;
        this.authed = false;
        this.emit('close', {});
        if (!this.stopped) this.schedule();
      }
    };
    ws.onerror = () => {};
  }

  schedule() {
    clearTimeout(this.timer);
    this.retry += 1;
    const delay = Math.min(8000, 700 * Math.pow(1.5, Math.min(this.retry, 8)));
    this.timer = setTimeout(() => {
      if (!this.stopped) this.open();
    }, delay);
  }

  send(msg) {
    if (this.ws && this.ws.readyState === 1 && this.authed) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }
}

export async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let data = {};
  try {
    data = await res.json();
  } catch (e) {
    data = {};
  }
  return { status: res.status, ...data };
}
