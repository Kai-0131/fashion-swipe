import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEASONS, BAND_COLORS, seasonCounts, bySeason, bandKind, accentsOf, looksUsing, validLookData } from '../docs/js/look-data.js';

const look = (id, o = {}) => ({ key: `box:${id}`, kind: 'look', genres: ['mode'], entry: { id, ...o } });

test('season counts count a look once per season, and looks without a season apart', () => {
  const m = [look('a', { seasons: ['autumn', 'winter'] }), look('b', { seasons: ['summer'] }), look('c'), { key: 'swipe:d', kind: 'look', genres: ['mode'] }];
  assert.deepEqual(seasonCounts(m), { spring: 0, summer: 1, autumn: 1, winter: 1, none: 2 });
  assert.deepEqual(Object.keys(SEASONS), ['spring', 'summer', 'autumn', 'winter']);
});

test('bySeason keeps matching looks; no season keeps everything', () => {
  const m = [look('a', { seasons: ['winter'] }), look('b', { seasons: ['summer'] }), look('c')];
  assert.deepEqual(bySeason(m, 'winter').map((x) => x.entry.id), ['a']);
  assert.equal(bySeason(m, null).length, 3);
});

test('bandKind: only base colours, one accent, two or more accents', () => {
  const b = (...n) => n.map((x) => ({ n: x, x: BAND_COLORS[x].x }));
  assert.equal(bandKind(b('黒', 'デニム', '白')), 'base');
  assert.equal(bandKind(b('赤', '黒', '赤')), 'one');
  assert.equal(bandKind(b('赤', '緑', '白')), 'two');
  assert.equal(bandKind(undefined), null);
  assert.equal(bandKind(b('黒', '薄いデニム', '黒'), ['赤']), 'one', 'a red hood counts too');
  assert.equal(bandKind(b('赤', '黒', '黒'), ['赤']), 'one');
  assert.equal(bandKind(b('赤', '黒', '黒'), ['青', '白']), 'two');
  assert.deepEqual(accentsOf(b('赤', '黒', '黒'), ['青', '白', '謎色']), ['赤', '青']);
});

test('looksUsing finds looks by the basic piece they use', () => {
  const m = [look('a', { basics: ['jeans-blue'] }), look('b', { basics: [] }), look('c')];
  assert.deepEqual(looksUsing(m, 'jeans-blue').map((x) => x.entry.id), ['a']);
});

test('validLookData keeps only known seasons, three known colours and known basics', () => {
  const band = (n) => ({ x: BAND_COLORS[n].x, n });
  assert.deepEqual(validLookData({ seasons: ['winter', 'x', 'winter'], colors: ['黒', 'デニム', '白'], basics: ['jeans-blue', 'zzz'] }, ['jeans-blue']),
    { seasons: ['winter'], bands: [band('黒'), band('デニム'), band('白')], basics: ['jeans-blue'] });
  assert.deepEqual(validLookData({ colors: ['黒', '謎色', '白'] }, []), {});
  assert.deepEqual(validLookData({ colors: ['黒', '白'] }, []), {});
  assert.deepEqual(validLookData({ accents: ['赤', '黒', '謎色', '赤'] }, []), { accents: ['赤'] });
  assert.deepEqual(validLookData({ seasons: 'winter', colors: ['黒', 'constructor', '白'] }, []), {});
});

test('slidesOf lines up the groups in order, starts at the tapped one, and skips shop items that open elsewhere', async () => {
  const { slidesOf } = await import('../docs/js/look-data.js');
  const m = (key, source = 'insta') => ({ key, source });
  const groups = [{ label: 'A', list: [m('1'), m('s', 'swipe'), m('2')] }, { label: 'B', list: [m('2'), m('3')] }];
  const r = slidesOf(groups, 1, m('2'));
  assert.deepEqual(r.slides.map((s) => `${s.label}${s.m.key} ${s.n}/${s.of}`), ['A1 1/2', 'A2 2/2', 'B2 1/2', 'B3 2/2']);
  assert.equal(r.start, 2);
  assert.equal(slidesOf(groups, 0, m('2')).start, 1);
});

test('slidesOf still shows a look that is in none of the groups', async () => {
  const { slidesOf } = await import('../docs/js/look-data.js');
  const x = { key: 'x', source: 'memo' };
  const r = slidesOf([], 0, x);
  assert.deepEqual([r.slides.map((s) => s.m.key), r.start], [['x'], 0]);
});
