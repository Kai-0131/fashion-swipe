import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toMembers, buildGenreIndex, membersOf } from '../docs/js/genre-index.js';

const entry = (o = {}) => ({ id: 'e1', img: 'i1', added: '2026-12-01', kind: 'look', genres: ['mode'], suit: '○', origin: 'insta', ...o });
const swipe = (o = {}) => ({ itemId: 's1', kind: 'item', verdict: 'like', at: '2026-11-20T00:00:00Z', snapshot: { genres: ['cityboy'], kind: 'top' }, ...o });
const base = { entries: [], swipes: {}, myPhotos: [], genreFixes: {}, faceBadgeOf: () => null };
const order = ['amekaji-work', '90s-denim', 'cityboy', 'mode', 'y2k'];

test('one look in two genres counts in both', () => {
  const m = toMembers({ ...base, entries: [entry({ genres: ['mode', 'y2k'] })] });
  const idx = buildGenreIndex(m, { covers: {}, genreOrder: order });
  assert.deepEqual(idx.map((r) => [r.genre, r.count]), [['mode', 1], ['y2k', 1]]);
});

test('meh swipes are left out', () => {
  const m = toMembers({ ...base, swipes: { a: swipe({ itemId: 'a', verdict: 'meh' }), b: swipe({ itemId: 'b', verdict: 'fav' }) } });
  assert.deepEqual(m.map((x) => x.id), ['b']);
});

test('myPhotos already in the box are not doubled', () => {
  const m = toMembers({ ...base, entries: [entry({ id: 'photo-001', origin: 'memo' })], myPhotos: [{ id: 'photo-001', genres: ['mode'] }, { id: 'photo-002', genres: ['mode'] }] });
  assert.deepEqual(m.map((x) => [x.id, x.source]).sort(), [['photo-001', 'memo'], ['photo-002', 'memo']]);
  assert.equal(m.length, 2);
});

test('genreFixes override snapshot genres', () => {
  const m = toMembers({ ...base, swipes: { a: swipe({ itemId: 'a' }) }, genreFixes: { a: ['y2k'] } });
  assert.deepEqual(m[0].genres, ['y2k']);
});

test('swipe suit comes from the face badge', () => {
  const sw = { a: swipe({ itemId: 'a' }), b: swipe({ itemId: 'b' }), c: swipe({ itemId: 'c' }) };
  const badge = { a: 'near', b: 'far', c: null };
  const m = toMembers({ ...base, swipes: sw, faceBadgeOf: (s) => badge[s.itemId] });
  assert.deepEqual(Object.fromEntries(m.map((x) => [x.id, x.suit])), { a: '○', b: '△', c: null });
});

test('order is count desc then genreOrder', () => {
  const m = toMembers({ ...base, entries: [entry({ id: 'a', genres: ['y2k'] }), entry({ id: 'b', genres: ['cityboy'] }), entry({ id: 'c', genres: ['y2k'] })] });
  const idx = buildGenreIndex(m, { covers: {}, genreOrder: order });
  assert.deepEqual(idx.map((r) => r.genre), ['y2k', 'cityboy']);
  const m2 = toMembers({ ...base, entries: [entry({ id: 'a', genres: ['y2k'] }), entry({ id: 'b', genres: ['cityboy'] })] });
  assert.deepEqual(buildGenreIndex(m2, { covers: {}, genreOrder: order }).map((r) => r.genre), ['cityboy', 'y2k']);
});

test('accessory row appears last only when there is one', () => {
  const none = toMembers({ ...base, entries: [entry()] });
  assert.ok(!buildGenreIndex(none, { covers: {}, genreOrder: order }).some((r) => r.genre === 'accessory'));
  const m = toMembers({ ...base, entries: [entry(), entry({ id: 'x', kind: 'item', itemKind: 'accessory', genres: ['y2k'] })], swipes: { s: swipe({ itemId: 's', snapshot: { genres: ['mode'], kind: 'accessory' } }) } });
  const idx = buildGenreIndex(m, { covers: {}, genreOrder: order });
  assert.equal(idx.at(-1).genre, 'accessory');
  assert.equal(idx.at(-1).count, 2);
  assert.equal(membersOf(m, 'accessory').length, 2);
});

test('members sort ◎ ○ △ none then newest', () => {
  const m = toMembers({ ...base, entries: [
    entry({ id: 'n', suit: null, added: '2026-12-05' }), entry({ id: 't', suit: '△' }), entry({ id: 'o1', suit: '○', added: '2026-11-01' }),
    entry({ id: 'o2', suit: '○', added: '2026-12-02' }), entry({ id: 'w', suit: '◎' }),
  ] });
  assert.deepEqual(membersOf(m, 'mode').map((x) => x.id), ['w', 'o2', 'o1', 't', 'n']);
});

test('cover falls back to newest when the chosen one is gone', () => {
  const m = toMembers({ ...base, entries: [entry({ id: 'a', added: '2026-11-01' }), entry({ id: 'b', added: '2026-12-01' })] });
  const chosen = m.find((x) => x.id === 'a').key;
  assert.equal(buildGenreIndex(m, { covers: { mode: chosen }, genreOrder: order })[0].cover.id, 'a');
  assert.equal(buildGenreIndex(m, { covers: { mode: 'gone' }, genreOrder: order })[0].cover.id, 'b');
});

test('sideOf puts looks, memo photos and swipe looks on the look side', async () => {
  const { sideOf } = await import('../docs/js/genre-index.js');
  const m = toMembers({ ...base, entries: [entry({ id: 'l' }), entry({ id: 'i', kind: 'item', itemKind: 'bottom' })], myPhotos: [{ id: 'p', genres: ['mode'] }],
    swipes: { a: swipe({ itemId: 'a', kind: 'look' }), b: swipe({ itemId: 'b' }) } });
  assert.deepEqual(Object.fromEntries(m.map((x) => [x.id, sideOf(x)])), { l: 'look', i: 'item', p: 'look', a: 'look', b: 'item' });
});

test('genre fixes apply to box entries', () => {
  const m = toMembers({ ...base, entries: [entry({ id: 'x', genres: ['mode'] })], genreFixes: { 'box:x': ['y2k'] } });
  assert.deepEqual(m[0].genres, ['y2k']);
});

test('like stars scale to the top genre with fav counted twice', async () => {
  const { ratingsOf } = await import('../docs/js/genre-index.js');
  const m = toMembers({ ...base, swipes: {
    a: swipe({ itemId: 'a', verdict: 'fav', snapshot: { genres: ['cityboy'] } }), b: swipe({ itemId: 'b', snapshot: { genres: ['cityboy'] } }),
    c: swipe({ itemId: 'c', snapshot: { genres: ['mode'] } }) } });
  const r = ratingsOf(m);
  assert.equal(r.cityboy.like, 5);
  assert.equal(r.mode.like, 2);
});

test('suit stars average marked members and need three', async () => {
  const { ratingsOf } = await import('../docs/js/genre-index.js');
  const m = toMembers({ ...base, entries: [entry({ id: 'a', suit: '◎' }), entry({ id: 'b', suit: '◎' }), entry({ id: 'c', suit: '○' }), entry({ id: 'd', suit: null })] });
  assert.equal(ratingsOf(m).mode.suit, 4);
  const two = toMembers({ ...base, entries: [entry({ id: 'a', suit: '◎' }), entry({ id: 'b', suit: '△' })] });
  assert.equal(ratingsOf(two).mode.suit, null);
});

test('a genre with no marks has suit null', async () => {
  const { ratingsOf } = await import('../docs/js/genre-index.js');
  const m = toMembers({ ...base, myPhotos: [{ id: 'p1', genres: ['mode'] }, { id: 'p2', genres: ['mode'] }, { id: 'p3', genres: ['mode'] }] });
  assert.equal(ratingsOf(m).mode.suit, null);
  assert.equal(ratingsOf(m).mode.like, 5);
});
