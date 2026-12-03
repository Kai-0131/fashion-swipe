// Guides from the box: what goes with what (colours, trouser shapes), each with the saved looks that show it.
import { state } from '../app.js';
import { el, person } from './look-pic.js';

const guides = () => state.vault.index?.guides ?? [];
const isHex = (x) => /^#[0-9a-f]{6}$/i.test(x ?? '');

function swatch(x) {
  const s = el('i', 'gd-sw');
  s.style.background = x;
  return s;
}

export function guideLinks() {
  const box = el('div', 'gd-links');
  for (const g of guides()) {
    const a = el('a');
    a.href = `#library/${encodeURIComponent(`guide:${g.id}`)}`;
    a.append(el('b', null, g.title), el('span', null, g.lead ?? ''));
    const sample = g.rows.map((r) => r.x).filter(isHex);
    if (sample.length) { const s = el('span', 'gd-strip'); s.append(...sample.map(swatch)); a.append(s); }
    box.append(a);
  }
  return box;
}

const looksOf = (r, members) => (r.looks ?? []).map((id) => members.find((m) => m.entry?.id === id)).filter(Boolean);

function row(r, looks, onOpen) {
  const sec = el('section', 'gd-row');
  const h = el('h3');
  if (isHex(r.x)) h.append(swatch(r.x));
  h.append(el('span', null, r.n));
  if (r.tag) h.append(el('small', null, r.tag));
  const ul = el('ul', r.with.some((w) => isHex(w.x)) ? 'gd-with colors' : 'gd-with');
  for (const w of r.with) { const li = el('li'); if (isHex(w.x)) li.append(swatch(w.x)); li.append(el('span', null, w.n)); ul.append(li); }
  sec.append(h, ul);
  if (r.avoid) sec.append(el('p', 'gd-avoid', `避ける: ${r.avoid}`));
  if (looks.length) { const p = el('div', 'ppl'); p.append(...looks.map((m) => person(m, onOpen))); sec.append(p); }
  return sec;
}

export function renderGuide(view, id, members, onOpen) {
  const back = el('a', 'back', '← 基本の一覧');
  back.href = '#library';
  view.append(back);
  const g = guides().find((x) => x.id === id);
  if (!g) { view.append(el('p', 'muted', 'この早見表は見つかりませんでした。')); return; }
  view.append(el('h2', null, g.title));
  if (g.note) view.append(el('p', null, g.note));
  const groups = g.rows.map((r) => ({ label: r.n, list: looksOf(r, members) }));
  g.rows.forEach((r, i) => view.append(row(r, groups[i].list, (m) => onOpen(m, groups, i))));
  if (/^https:\/\//.test(g.source?.url ?? '')) {
    const p = el('p', 'muted', '出どころ: ');
    const a = el('a', null, g.source.name || '元の投稿');
    a.href = g.source.url; a.target = '_blank'; a.rel = 'noopener';
    p.append(a);
    view.append(p);
  }
}
