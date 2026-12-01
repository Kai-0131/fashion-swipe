// Detail sheet for one collected outfit or item from the private box (or a collected photo).
import { genreName } from '../app.js';
import { openGenreFix } from './genre-fix.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const WEATHER = [['sun', '冬の晴れ'], ['rain', '雨'], ['snow', '雪・氷点下']];

function section(label, node) {
  const d = el('div', 'vs-sec');
  d.append(el('p', 'vs-lbl', label), node);
  return d;
}

export function openVaultSheet(member, url, onChanged = () => {}) {
  const e = member.entry ?? {};
  let shut = () => {};
  const sheet = el('div', 'sheet');
  const box = el('div', 'vs');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  const head = el('div', 'vs-head');
  head.append(el('h2', null, e.title || 'メモから集めた写真'));
  const close = el('button', 'btn', '閉じる');
  close.type = 'button';
  head.append(close);
  box.append(head);

  if (url) { const img = el('img', 'vs-img'); img.src = url; img.alt = e.title ?? ''; box.append(img); }
  else box.append(el('p', 'muted', '写真を読み込み中です。次に開いた時に出ます。'));

  if (e.items?.length) { const ul = el('ul', 'vs-items'); for (const x of e.items) ul.append(el('li', null, x)); box.append(section(e.kind === 'item' ? '中身' : '着ている物', ul)); }
  const tags = el('div', 'chips');
  for (const g of member.genres) tags.append(el('span', 'tag', genreName(g)));
  if (member.entry) {
    const fix = el('button', 'fix', '系統を直す');
    fix.type = 'button';
    fix.addEventListener('click', () => { shut(); openGenreFix({ id: `box:${member.id}`, genres: member.genres }, onChanged); });
    tags.append(fix);
  }
  box.append(section('系統', tags));
  if (member.suit || e.fit) box.append(section('似合うか', el('p', null, [member.suit, e.fit].filter(Boolean).join(' '))));
  if (e.weather) {
    const dl = el('dl', 'vs-wx');
    for (const [k, label] of WEATHER) if (e.weather[k]) dl.append(el('dt', null, label), el('dd', null, e.weather[k]));
    box.append(section('バンクーバーの冬で', dl));
  }
  if (e.shop) {
    const p = el('p', null, e.shop);
    if (e.shopUrl) { const a = el('a', null, ' お店を開く'); a.href = e.shopUrl; a.target = '_blank'; a.rel = 'noopener'; p.append(a); }
    box.append(section('お店', p));
  }
  if (e.source?.url) {
    const p = el('p');
    const a = el('a', null, e.source.name || '元の投稿'); a.href = e.source.url; a.target = '_blank'; a.rel = 'noopener';
    p.append(a);
    if (e.added) p.append(el('span', 'muted', `（${e.added} に保存）`));
    box.append(section('出どころ', p));
  } else if (member.source === 'memo') box.append(section('出どころ', el('p', null, 'iPhone のメモ「ファッション」')));

  shut = () => { sheet.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (ev) => { if (ev.key === 'Escape') shut(); };
  close.addEventListener('click', shut);
  sheet.addEventListener('click', (ev) => { if (ev.target === sheet) shut(); });
  document.addEventListener('keydown', onKey);
  sheet.append(box);
  document.body.append(sheet);
  close.focus();
}
