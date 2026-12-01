// Library: genre bar chart, then a genre index (cover photo, name, count). Each genre opens its own page
// mixing the private box, collected photos and liked shop items, best-suited first.
import { state, scoringSwipes, genreName, save } from '../app.js';
import { genreScores } from '../learn.js';
import { faceBadge } from '../colors.js';
import { toMembers, buildGenreIndex, membersOf, sideOf, ratingsOf } from '../genre-index.js';
import { changeRecord } from './detail.js';
import { openVaultSheet } from './vault-sheet.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SOURCES = [[null, 'すべて'], ['memo', '集めた'], ['insta', 'インスタ'], ['swipe', 'スワイプ']];
const SOURCE_JA = { memo: '集めた', insta: 'インスタ', swipe: 'スワイプ' };
const WEATHER = [['sun', '冬の晴れ'], ['rain', '雨'], ['snow', '雪']];
const page = { source: null, pickCover: false, removeMode: false, genre: null };

const blobUrls = new WeakMap();
function urlOf(x) {
  if (!x) return null;
  if (typeof x === 'string') return x;
  if (!blobUrls.has(x)) blobUrls.set(x, URL.createObjectURL(x));
  return blobUrls.get(x);
}

function imageOf(m) {
  if (m.source === 'swipe') return m.swipe?.snapshot?.image ?? null;
  if (m.entry) return urlOf(state.vault.images.get(m.entry.img));
  return urlOf(m.photo);
}

function members() {
  return toMembers({
    entries: state.vault.index?.entries ?? [],
    swipes: state.swipes,
    myPhotos: state.myPhotos,
    genreFixes: state.genreFixes,
    faceBadgeOf: (s) => (state.settings && Array.isArray(s.snapshot?.colors) ? faceBadge(s.snapshot, state.settings) : null),
  });
}

const labelOf = (g) => (g === 'accessory' ? '小物' : genreName(g));

function notices(view) {
  if (state.vaultNotice) view.append(el('p', 'notice warn', state.vaultNotice));
  const st = state.vault.status;
  if (st === 'badkey') view.append(el('p', 'notice warn', '鍵が合いません。設定用リンクを開き直すか、設定の「集めた服の箱」に貼り直してください。'));
  else if (st === 'nokey' && !state.vault.index?.entries.length) view.append(el('p', 'notice info', '設定用リンクを開くか、設定の「集めた服の箱」に貼ると、集めた服がここに入ります。'));
}

function bars(view) {
  view.append(el('h2', null, '好きなジャンルの割合'));
  const scores = genreScores(scoringSwipes());
  const rows = Object.entries(scores).map(([g, e]) => [g, e.likes + e.favs * 2]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (rows.length === 0) { view.append(el('p', 'muted', 'まだ記録がありません。スワイプで「好き」「お気に入り」を付けるとここに出ます。')); return; }
  const box = el('div', 'bars');
  const max = rows[0][1];
  for (const [g, v] of rows) {
    const r = el('div', 'bar');
    const track = el('div', 'track');
    const fill = el('div', 'fill');
    fill.style.width = `${Math.round((v / max) * 100)}%`;
    track.append(fill);
    r.append(el('span', null, genreName(g)), track, el('span', 'n', String(v)));
    box.append(r);
  }
  view.append(box);
}

const SIDES = [['look', 'コーデ'], ['item', '服']];
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
const sideMembers = () => members().filter((m) => sideOf(m) === state.librarySide);

function sideSwitch(view, rerender) {
  const seg = el('div', 'seg side');
  for (const [v, label] of SIDES) {
    const b = el('button', 'chip', label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(state.librarySide === v));
    b.addEventListener('click', async () => { state.librarySide = v; await save('librarySide'); rerender(); });
    seg.append(b);
  }
  view.append(seg);
}

function inboxRow(view) {
  const ib = state.vault.index?.inbox;
  if (!ib) return;
  const d = el('details', 'inbox');
  const when = ib.processedAt ? new Date(ib.processedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const failed = ib.failed ?? [];
  d.append(el('summary', null, `受け取り箱: ${when} に処理 ・ 待ち ${ib.pending ?? 0} ・ うまくいかなかった ${failed.length} ・ 決めポーズ待ち ${ib.needsPose ?? 0}`));
  if (ib.needsLogin) d.append(el('p', 'notice warn', 'パソコンの Claude のログインが切れています。パソコンで claude を開いて /login してください。送った物は消えずに待っています。'));
  if (failed.length) { const ul = el('ul', 'muted'); for (const x of failed) ul.append(el('li', null, `${x.name}: ${x.reason}`)); d.append(ul); }
  else d.append(el('p', 'muted', 'うまくいかなかった物はありません。'));
  view.append(d);
}

function card(r, rating) {
  const a = el('a', 'gcard');
  a.href = `#library/${encodeURIComponent(r.genre)}`;
  const ph = el('div', 'gc-ph');
  const src = imageOf(r.cover);
  if (src) { const img = el('img'); img.src = src; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; ph.append(img); }
  const body = el('div', 'gc-body');
  const name = el('span', 'gc-name');
  name.append(el('span', 'gc-t', labelOf(r.genre)), el('span', 'gc-n', String(r.count)));
  body.append(name);
  body.append(el('span', 'gc-star', rating?.suit ? `似合う ${stars(rating.suit)}` : '似合う 判定中'));
  body.append(el('span', 'gc-star', `好き ${stars(rating?.like ?? 1)}`));
  a.append(ph, body);
  return a;
}

function renderIndex(view) {
  const rerender = () => { view.replaceChildren(); renderIndex(view); };
  notices(view);
  sideSwitch(view, rerender);
  inboxRow(view);
  const list = sideMembers();
  const rows = buildGenreIndex(list, { covers: state.genreCovers, genreOrder: state.genres.genres.map((g) => g.id) });
  if (rows.length === 0) {
    view.append(el('p', 'muted', state.librarySide === 'look' ? 'まだありません。コーデは「服に送る」やメモの写真で増えます。' : 'まだありません。服はスワイプの「好き」「お気に入り」で増えます。'));
  } else {
    const ratings = ratingsOf(list);
    const grid = el('div', 'gcards');
    for (const r of rows) grid.append(card(r, ratings[r.genre]));
    view.append(grid);
    // Three rows of cards fill one screen below whatever sits above the grid.
    requestAnimationFrame(() => {
      const top = grid.getBoundingClientRect().top + window.scrollY;
      grid.style.gridAutoRows = `max(150px, calc((100dvh - ${Math.round(top)}px - var(--tabs-h) - env(safe-area-inset-bottom) - 20px) / 3))`;
    });
  }
  bars(view);
}

async function copyWord(word, btn) {
  try { await navigator.clipboard.writeText(word); btn.classList.add('copied'); setTimeout(() => btn.classList.remove('copied'), 1200); }
  catch { const r = document.createRange(); r.selectNodeContents(btn); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
}

function searchWords(view, genre) {
  const w = state.genres.genres.find((g) => g.id === genre)?.searchWords;
  if (!w) return;
  const d = el('details', 'words');
  d.append(el('summary', null, 'インスタ検索ワード（タップでコピー）'));
  for (const [k, label] of [['base', '基本'], ...WEATHER]) {
    const row = el('div', 'chips');
    row.append(el('span', 'muted', label));
    for (const word of w[k] ?? []) { const b = el('button', 'chip', word); b.type = 'button'; b.addEventListener('click', () => copyWord(word, b)); row.append(b); }
    d.append(row);
  }
  d.append(el('p', 'muted', 'インスタの検索窓を長押しして「ペースト」。#付きは「タグ」タブで。'));
  view.append(d);
}

function genreNotes(view, genre) {
  const n = state.vault.index?.genreNotes?.[genre];
  if (!n) return;
  const box = el('div', 'gnotes');
  const list = (label, arr) => { if (!arr?.length) return; const ul = el('ul'); for (const x of arr) ul.append(el('li', null, x)); const d = el('div'); d.append(el('p', 'vs-lbl', label), ul); box.append(d); };
  list('注意点', n.cautions);
  list('土台の服', n.base);
  list('切り替えの1〜2点', n.switch);
  if (n.weather) list('バンクーバーの冬で', [['sun', '晴れ'], ['rain', '雨'], ['snow', '雪']].filter(([k]) => n.weather[k]).map(([k, l]) => `${l}: ${n.weather[k]}`));
  view.append(box);
}

function renderGenre(view, genre) {
  if (page.genre !== genre) Object.assign(page, { source: null, pickCover: false, removeMode: false, genre });
  const rerender = () => { view.replaceChildren(); renderGenre(view, genre); };
  const back = el('a', 'back', '← 系統の一覧'); back.href = '#library';
  view.append(back, el('h2', null, `${labelOf(genre)}（${state.librarySide === 'look' ? 'コーデ' : '服'}）`));
  genreNotes(view, genre);
  searchWords(view, genre);

  const tools = el('div', 'seg');
  const pick = el('button', page.pickCover ? 'btn primary' : 'btn', page.pickCover ? '代表選びをやめる' : '代表を選ぶ');
  pick.type = 'button';
  pick.addEventListener('click', () => { page.pickCover = !page.pickCover; page.removeMode = false; rerender(); });
  const rm = el('button', page.removeMode ? 'btn primary' : 'btn', page.removeMode ? '外すのをやめる' : '選んで外す');
  rm.type = 'button';
  rm.addEventListener('click', () => { page.removeMode = !page.removeMode; page.pickCover = false; rerender(); });
  tools.append(pick, rm);
  view.append(tools);
  if (page.pickCover) view.append(el('p', 'notice info', '代表にしたい写真をタップしてください。'));
  if (page.removeMode) view.append(el('p', 'notice warn', 'スワイプで付けた物だけ外せます。外した物は「普通」になり、もう出てきません。'));

  const all = membersOf(sideMembers(), genre);
  const seg = el('div', 'seg');
  for (const [v, label] of SOURCES) {
    const n = v ? all.filter((m) => m.source === v).length : all.length;
    const c = el('button', 'chip', `${label} ${n}`);
    c.type = 'button';
    c.setAttribute('aria-pressed', String(page.source === v));
    c.addEventListener('click', () => { page.source = v; rerender(); });
    seg.append(c);
  }
  view.append(seg);

  const grid = el('div', 'grid');
  for (const m of all.filter((x) => !page.source || x.source === page.source)) {
    const b = el('button', 'cell');
    b.type = 'button';
    const src = imageOf(m);
    if (src) { const i = el('img'); i.src = src; i.alt = m.title ?? ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; b.append(i); }
    else b.append(el('span', 'loading', '読み込み中'));
    if (m.suit) b.append(el('span', 'suit', m.suit));
    b.append(el('span', 'mark', SOURCE_JA[m.source]));
    if (state.genreCovers[genre] === m.key) b.classList.add('is-cover');
    b.addEventListener('click', async () => {
      if (page.pickCover) {
        state.genreCovers = { ...state.genreCovers, [genre]: m.key };
        await save('genreCovers');
        page.pickCover = false;
        rerender();
        return;
      }
      if (page.removeMode) {
        if (m.source !== 'swipe') return;
        if (!confirm('この服を外して「普通」にしますか？')) return;
        await changeRecord(m.id, 'meh');
        rerender();
        return;
      }
      if (m.source === 'swipe') {
        if (m.kind === 'item') location.hash = `#detail/${encodeURIComponent(m.id)}`;
        else if (m.swipe?.snapshot?.url) window.open(m.swipe.snapshot.url, '_blank', 'noopener');
        return;
      }
      openVaultSheet(m, src, rerender);
    });
    grid.append(b);
  }
  view.append(grid);
}

export function renderLibrary(view, arg) {
  if (arg) renderGenre(view, decodeURIComponent(arg));
  else renderIndex(view);
}

