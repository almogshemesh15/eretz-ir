import { h, hueOf, fmtNum } from './util.js';

export function avatarEl(p, cls) {
  const frame = p.frame ? ' ' + p.frame : '';
  return h('div', { class: 'avatar ' + (cls || '') + frame, style: { '--h': hueOf(p.id || p.name || 'x') } }, p.emoji);
}

export function nameEl(p, cls) {
  return h('span', { class: (cls || '') + (p.fx ? ' ' + p.fx : '') }, p.name);
}

export function levelPill(level) {
  return h('span', { class: 'lvl-pill' }, 'רמה ' + level);
}

export function coinChip(n) {
  return h('span', { class: 'coin-chip' }, '🪙 ' + fmtNum(n));
}
