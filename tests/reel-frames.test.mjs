import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reelUrlOk, stillTimes, sheetCols } from '../tools/reel-frames.mjs';

test('opens only plain instagram reel and post addresses', () => {
  assert.equal(reelUrlOk('https://www.instagram.com/reel/DBUl46_h3Z0/'), true);
  assert.equal(reelUrlOk('https://www.instagram.com/p/ABC_1-2/'), true);
  assert.equal(reelUrlOk('https://www.instagram.com/reel/DBUl46_h3Z0/?igsh=x'), false);
  assert.equal(reelUrlOk('https://evil.example/reel/x/'), false);
  assert.equal(reelUrlOk('https://www.instagram.com.evil.example/reel/x/'), false);
  assert.equal(reelUrlOk('http://www.instagram.com/reel/x/'), false);
  assert.equal(reelUrlOk('javascript:alert(1)'), false);
  assert.equal(reelUrlOk(undefined), false);
});

test('one still moment per half second, the calmest in each window', () => {
  const diffs = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((t, i) => ({ t, s: [50, 9, 40, 30, 60, 70, 5, 80, 90][i] }));
  assert.deepEqual(stillTimes(diffs, 1.0), [0.2, 0.7]);
});

test('never more than 48 moments, even for a long video', () => {
  const diffs = Array.from({ length: 900 }, (_, i) => ({ t: +((i + 1) * 0.1).toFixed(2), s: 10 }));
  const times = stillTimes(diffs, 90);
  assert.equal(times.length, 48);
  assert.ok(times.every((t, i) => i === 0 || t > times[i - 1]));
});

test('a window with no measurement falls back to its middle', () => {
  assert.deepEqual(stillTimes([], 1.0), [0.25, 0.75]);
});

test('sheet columns grow with the number of frames', () => {
  assert.equal(sheetCols(10), 4);
  assert.equal(sheetCols(26), 6);
  assert.equal(sheetCols(48), 8);
});
