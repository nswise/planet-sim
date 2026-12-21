// POLISH (slice 4): the one panel of the interface (pure string builder,
// tested in node: tests/polish.test.mjs). Every panel has the same parts, in
// the same places, styled once in world.html's POLISH block:
//
//   .tvP          the frame: iron, a gold rule along the top, small radii
//   .tvPHead      the title bar: an optional icon, the title (display face),
//                 a subtitle, and the close button (x) at the right
//   .tvPTabs      tabs under the title (one is .on)
//   .tvPTools     a row of tools (search box, sort, filters)
//   .tvPBody      the scroll area (only this scrolls)
//   .tvPFoot      the footer: actions at the right, a hint at the left
//
// Buttons inside: .tvB (plain), .tvB.pri (the main action), .tvB.danger;
// list rows: .tvRow (.on when chosen, .new with an unread dot).
// The close button and tabs carry data-act / data-tab for the owner's click
// handler. The panel opens with .tvIn (a short rise and fade, none with
// reduce motion).

import { icon } from './icons.js';

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// o: { id?, cls?, title, sub?, icon?, close? (label; false = none), tabs?: [{ id, label, on, badge? }],
//      tools?: html, body: html, foot?: html, hint?: text, size?: 's' | 'm' | 'l' | 'xl' }
export function panelHtml(o) {
  const close = o.close === false ? '' : `<button type="button" class="tvX" data-act="close" title="${esc(o.close || 'Close')} (Esc)" aria-label="${esc(o.close || 'Close')}">${icon('close', { size: 14 })}</button>`;
  const head = `<div class="tvPHead">${o.icon ? `<span class="tvPIcon">${icon(o.icon, { size: 18 })}</span>` : ''}<div class="tvPTitles"><h2 class="tvPTitle">${esc(o.title)}</h2>${o.sub ? `<div class="tvPSub">${esc(o.sub)}</div>` : ''}</div>${close}</div>`;
  const tabs = o.tabs && o.tabs.length ? `<div class="tvPTabs" role="tablist">${o.tabs.map((t) => `<button type="button" role="tab" class="tvTab${t.on ? ' on' : ''}" data-tab="${esc(t.id)}" aria-selected="${t.on ? 'true' : 'false'}">${esc(t.label)}${t.badge ? ` <span class="tvBadge">${esc(t.badge)}</span>` : ''}</button>`).join('')}</div>` : '';
  const tools = o.tools ? `<div class="tvPTools">${o.tools}</div>` : '';
  const foot = o.foot || o.hint ? `<div class="tvPFoot">${o.hint ? `<span class="tvHint">${esc(o.hint)}</span>` : ''}<span class="tvPActs">${o.foot || ''}</span></div>` : '';
  return `<div class="tvP tvIn tvSize-${o.size || 'm'}${o.cls ? ' ' + esc(o.cls) : ''}"${o.id ? ` id="${esc(o.id)}"` : ''} role="dialog" aria-label="${esc(o.title)}">${head}${tabs}${tools}<div class="tvPBody">${o.body || ''}</div>${foot}</div>`;
}

export function btnHtml(label, attrs = {}, kind = '') {
  const a = Object.entries(attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  return `<button type="button" class="tvB${kind ? ' ' + kind : ''}"${a}>${esc(label)}</button>`;
}
