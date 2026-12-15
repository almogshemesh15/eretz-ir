import { h } from './util.js';
import { app } from './state.js';
import { api } from './net.js';

const scripts = {};

function loadScript(src) {
  if (scripts[src]) return scripts[src];
  scripts[src] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = resolve;
    s.onerror = () => {
      delete scripts[src];
      reject(new Error('load'));
    };
    document.head.appendChild(s);
  });
  return scripts[src];
}

async function submit(provider, idToken, name, onToken, setMsg) {
  setMsg('');
  let res;
  try {
    res = await api('/api/social', { provider, idToken, name });
  } catch (e) {
    res = { status: 0, error: 'אין חיבור לשרת. נסו שוב בעוד רגע' };
  }
  if (res.status === 200 && res.token) return onToken(res.token);
  setMsg(res.error || 'ההתחברות נכשלה, נסו שוב');
}

function googleButton(clientId, onToken, setMsg) {
  const box = h('div', { class: 'google-box' });
  loadScript('https://accounts.google.com/gsi/client')
    .then(() => {
      if (!window.google || !window.google.accounts) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        ux_mode: 'popup',
        auto_select: false,
        callback: r => submit('google', r.credential, '', onToken, setMsg)
      });
      const dark = document.documentElement.getAttribute('data-theme') === 'dark';
      window.google.accounts.id.renderButton(box, { type: 'standard', theme: dark ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: 'he', width: 300 });
    })
    .catch(() => {
      box.appendChild(h('div', { class: 'muted small center' }, 'לא הצלחנו לטעון את ההתחברות עם גוגל'));
    });
  return box;
}

export function socialBlock(onToken, setMsg) {
  const cfg = app.config || {};
  const parts = [];
  if (cfg.googleClientId) parts.push(googleButton(cfg.googleClientId, onToken, setMsg));
  if (!parts.length) return null;
  return h('div', { class: 'social-wrap' }, h('div', { class: 'or-line' }, h('span', null, 'או')), h('div', { class: 'social-list' }, parts));
}
