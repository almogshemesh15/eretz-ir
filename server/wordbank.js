import { setRuntimeWords, wordStatus, listInfo, runtimeList, builtinList, clean, fold } from '../public/js/words.js';

const LIMITS = { add: 5000, learned: 4000, block: 3000 };
const KINDS = ['add', 'learned', 'block'];

export function createWordbank(db, store) {
  if (!db.words || typeof db.words !== 'object') db.words = {};
  for (const k of KINDS) if (!db.words[k] || typeof db.words[k] !== 'object') db.words[k] = {};

  const apply = () => setRuntimeWords(db.words);
  apply();

  const norm = text => {
    const w = String(text || '').replace(/[‎‏‪-‮]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!clean(w) || !/[א-תa-z]/i.test(w)) return '';
    return w;
  };

  const listOf = (kind, key) => {
    if (!Array.isArray(db.words[kind][key])) db.words[kind][key] = [];
    return db.words[kind][key];
  };

  const dropFrom = (kind, key, word) => {
    const f = fold(word);
    const arr = db.words[kind][key];
    if (!Array.isArray(arr)) return false;
    const next = arr.filter(w => fold(w) !== f);
    const changed = next.length !== arr.length;
    if (changed) db.words[kind][key] = next;
    return changed;
  };

  const push = (kind, key, word) => {
    const arr = listOf(kind, key);
    arr.push(word);
    while (arr.length > LIMITS[kind]) arr.shift();
  };

  const changed = () => {
    apply();
    store.touch();
  };

  function add(key, text) {
    const w = norm(text);
    if (!w) return { ok: false, result: 'invalid' };
    let result = 'added';
    if (wordStatus(key, w) === 'blocked') {
      dropFrom('block', key, w);
      apply();
      if (wordStatus(key, w)) {
        changed();
        return { ok: true, result: 'unblocked', word: w };
      }
    }
    const st = wordStatus(key, w);
    if (st === 'builtin' || st === 'added') return { ok: true, result: 'exists', word: w };
    if (st === 'learned') {
      dropFrom('learned', key, w);
      result = 'promoted';
    }
    push('add', key, w);
    changed();
    return { ok: true, result, word: w };
  }

  function addMany(key, raw) {
    const parts = String(raw || '')
      .split(/[\n,;،]+/)
      .map(x => x.trim())
      .filter(Boolean)
      .slice(0, 500);
    const out = { added: 0, exists: 0, invalid: 0, unblocked: 0 };
    for (const p of parts) {
      const r = add(key, p);
      if (!r.ok) out.invalid += 1;
      else if (r.result === 'exists') out.exists += 1;
      else if (r.result === 'unblocked') out.unblocked += 1;
      else out.added += 1;
    }
    return out;
  }

  function block(key, text) {
    const w = norm(text);
    if (!w) return { ok: false };
    dropFrom('add', key, w);
    dropFrom('learned', key, w);
    if (wordStatus(key, w) !== 'blocked') push('block', key, w);
    changed();
    return { ok: true };
  }

  function remove(key, text, kind) {
    const w = norm(text);
    if (!w) return { ok: false };
    if (kind === 'block') {
      dropFrom('block', key, w);
      changed();
      return { ok: true };
    }
    if (kind === 'add' || kind === 'learned') {
      const did = dropFrom(kind, key, w);
      if (did) changed();
      return { ok: did };
    }
    return block(key, w);
  }

  function learn(key, text) {
    const w = norm(text);
    if (!w || wordStatus(key, w)) return false;
    push('learned', key, w);
    changed();
    return true;
  }

  function status(key, text) {
    return wordStatus(key, text);
  }

  function info() {
    return listInfo();
  }

  function detail(key) {
    const rt = runtimeList(key);
    return { key, add: rt.add.slice().reverse(), learned: rt.learned.slice().reverse(), block: rt.block.slice().reverse(), builtin: builtinList(key).length };
  }

  return { add, addMany, block, remove, learn, status, info, detail };
}
