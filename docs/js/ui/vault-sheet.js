// One saved look or item, full screen. A look stands in front of its own three colours (top, trousers, shoes);
// without a clean cut-out the photo is shown with the colours at its side.
import { state, genreName } from '../app.js';
import { SEASONS, BAND_KIND_JA, bandKind } from '../look-data.js';
import { el, imageOf, cutOf, picture, altOf } from './look-pic.js';
import { openGenreFix } from './genre-fix.js';

const WEATHER = [['sun', '冬の晴れ'], ['rain', '雨'], ['snow', '雪・氷点下']];

function section(label, node) {
  const d = el('div', 'vs-sec');
  d.append(el('p', 'vs-lbl', label), node);
  return d;
}

function plate(member) {
  const bands = member.entry?.bands ?? [];
  const cut = bands.length ? cutOf(member) : null;
  const src = cut ?? imageOf(member);
  if (!src) return el('p', 'muted vs-wait', '写真を読み込み中です。次に開いた時に出ます。');
  const p = el('div', cut ? 'plate' : bands.length ? 'plate side' : 'plate bare');
  if (bands.length) {
    const b = el('div', 'bands');
    for (const c of bands) { const s = el('span'); s.style.background = c.x; b.append(s); }
    p.append(b);
  }
  const img = picture(src, altOf(member));
  img.loading = 'eager';
  p.append(img);
  return p;
}

export function openVaultSheet(member, onChanged = () => {}) {
  const e = member.entry ?? {};
  let shut = () => {};
  const sheet = el('div', 'look');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', altOf(member));
  const close = el('button', 'look-x', '閉じる');
  close.type = 'button';
  sheet.append(close, plate(member));

  const box = el('div', 'vs');
  if (e.bands?.length) {
    const c = el('div', 'vs-colors');
    c.append(el('b', null, e.bands.map((b) => b.n).join(' / ')), el('span', null, BAND_KIND_JA[bandKind(e.bands)]));
    box.append(c);
  }
  box.append(el('h2', null, e.title || 'メモから集めた写真'));
  if (e.seasons?.length) box.append(section('季節', el('p', null, e.seasons.map((s) => SEASONS[s]).filter(Boolean).join('・'))));
  if (e.items?.length) { const ul = el('ul', 'vs-items'); for (const x of e.items) ul.append(el('li', null, x)); box.append(section(e.kind === 'item' ? '中身' : '着ている物', ul)); }
  const used = (state.vault.index?.basics ?? []).filter((b) => e.basics?.includes(b.id));
  if (used.length) {
    const row = el('div', 'links');
    for (const b of used) {
      const a = el('a', null, state.ownedBasics.includes(b.id) ? `✓ ${b.name}` : b.name);
      a.href = `#library/${encodeURIComponent(`basic:${b.id}`)}`;
      a.addEventListener('click', () => shut());
      row.append(a);
    }
    box.append(section('使っている基本の服（✓ = 持っている）', row));
  }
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
  sheet.append(box);

  const from = document.activeElement;
  // A step back in the browser also closes the look.
  shut = () => { sheet.remove(); document.body.classList.remove('locked'); document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', shut); from?.focus?.({ preventScroll: true }); };
  const onKey = (ev) => { if (ev.key === 'Escape') shut(); };
  close.addEventListener('click', shut);
  document.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', shut);
  document.body.classList.add('locked');
  document.body.append(sheet);
  close.focus();
}
