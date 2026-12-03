// Season, three main colours (top / trousers / shoes) and basic pieces of a saved look.
export const SEASONS = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };

// x = colour, a = accent (a real colour, not a base one)
export const BAND_COLORS = {
  '白': { x: '#f4f3ef' }, '明るいグレー': { x: '#c2c2c1' }, 'グレー': { x: '#8c8c8c' }, '濃いグレー': { x: '#55565a' }, '黒': { x: '#1c1c1f' },
  '生成り': { x: '#e2d8c3' }, 'ベージュ': { x: '#bda685' }, '黄土色': { x: '#c08a3e' }, '茶': { x: '#7a5a42' }, 'こげ茶': { x: '#42302a' },
  '紺': { x: '#232c48' }, '濃いデニム': { x: '#3f4c63' }, 'デニム': { x: '#6a82a3' }, '薄いデニム': { x: '#a9bccf' }, 'カーキ': { x: '#6d6a4c' }, '濃いカーキ': { x: '#42432f' },
  '赤': { x: '#b3282d', a: 1 }, 'ボルドー': { x: '#5c222b', a: 1 }, 'オレンジ': { x: '#cf6b2c', a: 1 }, '黄': { x: '#e6c548', a: 1 }, '黄緑': { x: '#a9b04a', a: 1 },
  '緑': { x: '#2f6b46', a: 1 }, '深緑': { x: '#22402f', a: 1 }, '青': { x: '#2f5fae', a: 1 }, '水色': { x: '#8fc1e3', a: 1 }, '青緑': { x: '#1e5a68', a: 1 },
  'ピンク': { x: '#e0a3b1', a: 1 }, '紫': { x: '#6a4a83', a: 1 },
};
export const BAND_KIND_JA = { base: '基本色だけ', one: '差し色1つ', two: '差し色2つ以上' };

const seasonsOf = (m) => m.entry?.seasons ?? [];

export function seasonCounts(members) {
  const n = { spring: 0, summer: 0, autumn: 0, winter: 0, none: 0 };
  for (const m of members) {
    const s = seasonsOf(m);
    if (!s.length) n.none++;
    for (const k of s) if (k in n) n[k]++;
  }
  return n;
}

export const bySeason = (members, season) => (season ? members.filter((m) => seasonsOf(m).includes(season)) : members);
export const looksUsing = (members, basicId) => members.filter((m) => m.entry?.basics?.includes(basicId));

// The saved looks to slide through, group after group, and where the tapped one stands. Shop items open elsewhere, so they are left out.
export function slidesOf(groups, at, member) {
  const slides = groups.flatMap((g, k) => g.list.filter((m) => m.source !== 'swipe').map((m, i, a) => ({ m, label: g.label, n: i + 1, of: a.length, k })));
  const start = slides.findIndex((s) => s.k === at && s.m.key === member.key);
  return start < 0 ? { slides: [{ m: member, label: '', n: 1, of: 1, k: 0 }], start: 0 } : { slides, start };
}

const isAccent = (name) => typeof name === 'string' && Object.hasOwn(BAND_COLORS, name) && !!BAND_COLORS[name].a;

// Accent colours in the look: among the three bands, and worn elsewhere (hat, hood, tie).
export const accentsOf = (bands, accents) => [...new Set([...bands.map((b) => b.n), ...(Array.isArray(accents) ? accents : [])].filter(isAccent))];

export function bandKind(bands, accents) {
  if (!Array.isArray(bands) || !bands.length) return null;
  const n = accentsOf(bands, accents).length;
  return n > 1 ? 'two' : n ? 'one' : 'base';
}

// What the sorting AI wrote, reduced to known values only.
export function validLookData(e, basicIds) {
  const pick = (list, ok) => (Array.isArray(list) ? [...new Set(list)].filter((v) => typeof v === 'string' && ok(v)) : []);
  const known = (n) => typeof n === 'string' && Object.hasOwn(BAND_COLORS, n);
  const out = {};
  const seasons = pick(e.seasons, (v) => Object.hasOwn(SEASONS, v));
  if (seasons.length) out.seasons = seasons;
  if (Array.isArray(e.colors) && e.colors.length === 3 && e.colors.every(known)) out.bands = e.colors.map((n) => ({ x: BAND_COLORS[n].x, n }));
  const accents = pick(e.accents, isAccent);
  if (accents.length) out.accents = accents;
  const basics = pick(e.basics, (v) => basicIds.includes(v));
  if (basics.length) out.basics = basics;
  return out;
}
