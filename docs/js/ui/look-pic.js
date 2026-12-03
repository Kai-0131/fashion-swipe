// Pictures of saved clothes, shared by the library, the basics and the opened look.
import { state } from '../app.js';
import { thumb } from '../format.js';

export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const blobUrls = new WeakMap();
export function urlOf(x) {
  if (!x) return null;
  if (typeof x === 'string') return x;
  if (!blobUrls.has(x)) blobUrls.set(x, URL.createObjectURL(x));
  return blobUrls.get(x);
}

export function imageOf(m) {
  if (m.source === 'swipe') { const src = m.swipe?.snapshot?.image; return src ? thumb(src, 600) : null; }
  if (m.entry) return urlOf(state.vault.images.get(m.entry.img));
  return urlOf(m.photo);
}

// The clean cut-out, when there is one and the phone already has it.
export const cutOf = (m) => urlOf(m.entry?.cutImg ? state.vault.images.get(m.entry.cutImg) : null);

// Clothes laid flat are wider than a person, so they are drawn smaller.
export const isFlat = (m) => { const wh = m.entry?.cutWH; return Array.isArray(wh) && wh[0] / wh[1] > 0.8; };

export function picture(src, alt, wh) {
  const i = el('img');
  if (Array.isArray(wh)) [i.width, i.height] = wh;
  i.alt = alt ?? '';
  i.loading = 'lazy';
  i.decoding = 'async';
  i.referrerPolicy = 'no-referrer';
  i.src = src;
  return i;
}

export const altOf = (m) => m.title || (m.entry?.bands ? `${m.entry.bands.map((b) => b.n).join('、')}のコーデ` : '保存したコーデ');

// One person standing on the line (cut-out), or a plain photo of the same height.
export function person(m, onOpen) {
  const b = el('button', 'person');
  b.type = 'button';
  const cut = cutOf(m);
  const src = cut ?? imageOf(m);
  if (cut && isFlat(m)) b.classList.add('flat');
  if (!cut) b.classList.add('photo');
  if (src) b.append(picture(src, altOf(m), cut ? m.entry.cutWH : null));
  else b.append(el('span', 'loading', '読み込み中'));
  b.addEventListener('click', () => onOpen(m));
  return b;
}
