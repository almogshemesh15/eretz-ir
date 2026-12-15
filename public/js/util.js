export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const sk of Object.keys(v)) {
          if (sk.startsWith('--')) el.style.setProperty(sk, v[sk]);
          else el.style[sk] = v[sk];
        }
      }
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      return;
    }
  },
  del(key) {
    try {
      localStorage.removeItem(key);
    } catch (e) {
      return;
    }
  },
  sget(key, fallback) {
    try {
      const v = sessionStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) {
      return fallback;
    }
  },
  sset(key, value) {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      return;
    }
  },
  sdel(key) {
    try {
      sessionStorage.removeItem(key);
    } catch (e) {
      return;
    }
  }
};

let audioCtx = null;
let soundOn = store.get('eretz-sound', true);

export function isSoundOn() {
  return soundOn;
}

export function setSound(v) {
  soundOn = v;
  store.set('eretz-sound', v);
}

function ctx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function tone(freq, dur, type, vol, delay) {
  if (!soundOn) return;
  try {
    const c = ctx();
    if (!c) return;
    const t0 = c.currentTime + (delay || 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(c.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  } catch (e) {
    return;
  }
}

export const sfx = {
  click() {
    tone(620, 0.06, 'triangle', 0.08);
  },
  tick() {
    tone(880, 0.05, 'square', 0.05);
  },
  tickLow() {
    tone(440, 0.06, 'square', 0.05);
  },
  join() {
    tone(523, 0.1, 'sine', 0.1);
    tone(784, 0.14, 'sine', 0.1, 0.09);
  },
  go() {
    tone(523, 0.12, 'triangle', 0.14);
    tone(659, 0.12, 'triangle', 0.14, 0.12);
    tone(784, 0.25, 'triangle', 0.14, 0.24);
  },
  stop() {
    tone(220, 0.25, 'sawtooth', 0.1);
    tone(165, 0.35, 'sawtooth', 0.1, 0.12);
  },
  end() {
    tone(392, 0.15, 'triangle', 0.12);
    tone(330, 0.15, 'triangle', 0.12, 0.14);
    tone(262, 0.3, 'triangle', 0.12, 0.28);
  },
  vote() {
    tone(300, 0.08, 'square', 0.06);
  },
  score() {
    tone(660, 0.08, 'sine', 0.1);
    tone(880, 0.12, 'sine', 0.1, 0.08);
  },
  win() {
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.2, 'triangle', 0.13, i * 0.13));
  },
  chat() {
    tone(740, 0.07, 'sine', 0.07);
  }
};

export function vibrate(pattern) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch (e) {
    return;
  }
}

let confettiRunning = false;

export function confetti(power) {
  const canvas = document.getElementById('confetti');
  if (!canvas || confettiRunning) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  canvas.style.display = 'block';
  const c = canvas.getContext('2d');
  c.scale(dpr, dpr);
  const colors = ['#6c5ce7', '#ff7675', '#fdcb6e', '#00b894', '#0984e3', '#fd79a8', '#e17055'];
  const n = power === 'big' ? 220 : 90;
  const parts = [];
  for (let i = 0; i < n; i++) {
    parts.push({
      x: Math.random() * window.innerWidth,
      y: -20 - Math.random() * window.innerHeight * 0.6,
      w: 6 + Math.random() * 7,
      hgt: 8 + Math.random() * 8,
      vx: -1.5 + Math.random() * 3,
      vy: 2 + Math.random() * 4,
      rot: Math.random() * 6,
      vr: -0.2 + Math.random() * 0.4,
      color: colors[Math.floor(Math.random() * colors.length)]
    });
  }
  confettiRunning = true;
  const end = Date.now() + (power === 'big' ? 6500 : 3500);
  const frame = () => {
    c.clearRect(0, 0, window.innerWidth, window.innerHeight);
    let alive = 0;
    for (const p of parts) {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.vy += 0.025;
      if (p.y < window.innerHeight + 30) alive++;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.fillStyle = p.color;
      c.fillRect(-p.w / 2, -p.hgt / 2, p.w, p.hgt);
      c.restore();
    }
    if (alive > 0 && Date.now() < end) requestAnimationFrame(frame);
    else {
      c.clearRect(0, 0, window.innerWidth, window.innerHeight);
      canvas.style.display = 'none';
      confettiRunning = false;
    }
  };
  requestAnimationFrame(frame);
}

export function toast(text, kind) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = h('div', { class: 'toast ' + (kind || '') }, text);
  box.appendChild(el);
  while (box.children.length > 4) box.removeChild(box.firstChild);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 350);
  }, 2800);
}

export function floatEmoji(emoji, name) {
  const box = document.getElementById('floaters');
  if (!box) return;
  const el = h('div', { class: 'floater', style: { left: 8 + Math.random() * 80 + '%' } }, h('span', { class: 'fe' }, emoji), name ? h('span', { class: 'fn' }, name) : null);
  box.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

export function hueOf(id) {
  let n = 0;
  for (let i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) % 360;
  return n;
}

export function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return m + ':' + String(s % 60).padStart(2, '0');
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

export function modal(title, body, actions) {
  const root = document.getElementById('modals');
  const close = () => back.remove();
  const back = h(
    'div',
    { class: 'modal-back', onClick: e => e.target === back && close() },
    h('div', { class: 'modal', role: 'dialog' }, h('h2', null, title), h('div', { class: 'modal-body' }, body), h('div', { class: 'modal-actions' }, actions ? actions(close) : h('button', { class: 'btn', onClick: close }, 'סגור')))
  );
  root.appendChild(back);
  return close;
}

export function fmtNum(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return String(n);
  return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
