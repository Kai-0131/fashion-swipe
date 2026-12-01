// Groups everything liked (box entries, collected photos, liked shop items) by genre for the library.
export const SUIT_RANK = { '◎': 0, '○': 1, '△': 2 };
const rank = (s) => SUIT_RANK[s] ?? 3;
const BADGE_SUIT = { near: '○', far: '△' };
const isAccessory = (m) => m.itemKind === 'accessory';

export function toMembers({ entries = [], swipes = {}, myPhotos = [], genreFixes = {}, faceBadgeOf = () => null }) {
  const out = [];
  const boxIds = new Set();
  for (const e of entries) {
    boxIds.add(e.id);
    out.push({ key: `box:${e.id}`, source: e.origin === 'memo' ? 'memo' : 'insta', id: e.id, kind: e.kind, itemKind: e.itemKind, genres: genreFixes[`box:${e.id}`] ?? e.genres ?? [], suit: e.suit ?? null, at: e.added ?? '0000', title: e.title, entry: e });
  }
  for (const p of myPhotos) {
    if (boxIds.has(p.id)) continue;
    out.push({ key: `mine:${p.id}`, source: 'memo', id: p.id, kind: 'look', genres: p.genres ?? [], suit: null, at: '0000', photo: p.photo });
  }
  for (const s of Object.values(swipes)) {
    if (s.verdict !== 'like' && s.verdict !== 'fav') continue;
    const snap = s.snapshot ?? {};
    out.push({ key: `swipe:${s.itemId}`, source: 'swipe', id: s.itemId, kind: s.kind === 'look' ? 'look' : 'item', itemKind: snap.kind, genres: genreFixes[s.itemId] ?? snap.genres ?? [], suit: BADGE_SUIT[faceBadgeOf(s)] ?? null, at: s.at ?? '0000', title: snap.title, swipe: s });
  }
  return out;
}

const newestFirst = (a, b) => String(b.at).localeCompare(String(a.at));

export function membersOf(members, genre) {
  const list = genre === 'accessory' ? members.filter(isAccessory) : members.filter((m) => m.genres.includes(genre));
  return list.sort((a, b) => rank(a.suit) - rank(b.suit) || newestFirst(a, b));
}

function row(members, genre, covers) {
  const list = genre === 'accessory' ? members.filter(isAccessory) : members.filter((m) => m.genres.includes(genre));
  const cover = list.find((m) => m.key === covers[genre]) ?? [...list].sort(newestFirst)[0];
  return { genre, count: list.length, cover };
}

export function buildGenreIndex(members, { covers = {}, genreOrder = [] }) {
  const genres = [...new Set(members.flatMap((m) => m.genres))];
  const pos = (g) => { const i = genreOrder.indexOf(g); return i === -1 ? genreOrder.length : i; };
  const rows = genres.map((g) => row(members, g, covers)).filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count || pos(a.genre) - pos(b.genre));
  const acc = row(members, 'accessory', covers);
  if (acc.count > 0) rows.push(acc);
  return rows;
}

// Looks (whole outfits) and single items are shown apart in the library.
export const sideOf = (m) => (m.kind === 'look' ? 'look' : 'item');

const SUIT_POINTS = { '◎': 3, '○': 2, '△': 1 };
const likePoints = (m) => (m.source === 'swipe' && m.swipe?.verdict === 'fav' ? 2 : 1);

// Stars per genre: like = share of the top genre's points (fav counts twice); suit = mean of ◎○△, needs 3 marks.
export function ratingsOf(members) {
  const groups = {};
  const add = (g, m) => (groups[g] ??= []).push(m);
  for (const m of members) { for (const g of m.genres) add(g, m); if (isAccessory(m)) add('accessory', m); }
  const points = Object.fromEntries(Object.entries(groups).map(([g, list]) => [g, list.reduce((n, m) => n + likePoints(m), 0)]));
  const max = Math.max(1, ...Object.values(points));
  const out = {};
  for (const [g, list] of Object.entries(groups)) {
    const marks = list.map((m) => SUIT_POINTS[m.suit]).filter(Boolean);
    const avg = marks.length >= 3 ? marks.reduce((a, b) => a + b, 0) / marks.length : null;
    out[g] = { like: Math.max(1, Math.ceil((points[g] / max) * 5)), suit: avg == null ? null : Math.round(1 + (avg - 1) * 2) };
  }
  return out;
}
