// The basics: a short list of plain pieces, which of them are owned, and the saved looks that use each one.
import { state, save } from '../app.js';
import { looksUsing } from '../look-data.js';
import { el, urlOf, picture, person } from './look-pic.js';
import { guideLinks } from './guides.js';

const owned = (id) => state.ownedBasics.includes(id);

function ownButton(b, rerender) {
  const btn = el('button', 'own', owned(b.id) ? '✓ 持っている' : '持っている');
  btn.type = 'button';
  btn.setAttribute('aria-pressed', String(owned(b.id)));
  btn.setAttribute('aria-label', `${b.name}を持っている`);
  btn.addEventListener('click', async () => {
    state.ownedBasics = owned(b.id) ? state.ownedBasics.filter((x) => x !== b.id) : [...state.ownedBasics, b.id];
    await save('ownedBasics');
    rerender();
  });
  return btn;
}

const photosOf = (b) => b.imgs.map((id) => urlOf(state.vault.images.get(id))).filter(Boolean);

export function renderBasics(view, members, rerender) {
  const list = state.vault.index?.basics ?? [];
  view.append(guideLinks());
  if (list.length === 0) { view.append(el('p', 'muted', '基本の服はまだ届いていません。設定用リンクを開くと入ります。')); return; }
  view.append(el('p', 'bs-sum', `持っている ${list.filter((b) => owned(b.id)).length} / ${list.length}`));
  const grid = el('div', 'bs-grid');
  for (const b of list) {
    const d = el('div', 'bs');
    const a = el('a', 'bs-a');
    a.href = `#library/${encodeURIComponent(`basic:${b.id}`)}`;
    const ph = el('span', 'bs-ph');
    const src = photosOf(b)[0];
    if (src) ph.append(picture(src, ''));
    const n = looksUsing(members, b.id).length;
    a.append(ph, el('span', 'bs-name', b.name), el('span', 'bs-n', n ? `保存コーデ ${n}` : '保存コーデなし'));
    d.append(a, ownButton(b, rerender));
    grid.append(d);
  }
  view.append(grid);
}

export function renderBasic(view, id, members, onOpen, rerender) {
  const back = el('a', 'back', '← 基本の一覧');
  back.href = '#library';
  view.append(back);
  const b = (state.vault.index?.basics ?? []).find((x) => x.id === id);
  if (!b) { view.append(el('p', 'muted', 'この服は見つかりませんでした。')); return; }
  view.append(el('h2', null, b.name));
  const ph = el('div', 'bs-big');
  for (const src of photosOf(b)) ph.append(picture(src, b.name));
  view.append(ph);
  if (b.note) view.append(el('p', null, b.note));
  view.append(ownButton(b, rerender));
  const looks = looksUsing(members, id);
  view.append(el('h2', null, `これを使った保存コーデ ${looks.length}`));
  if (looks.length === 0) { view.append(el('p', 'muted', 'まだありません。')); return; }
  const crowd = el('div', 'crowd');
  for (const m of looks) crowd.append(person(m, (x) => onOpen(x, [{ label: b.name, list: looks }])));
  view.append(crowd);
}
