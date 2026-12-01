import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickInboxFiles, lockIsStale, extractInstaUrl } from '../tools/inbox-watch.mjs';

test('picks only handled kinds', () => {
  assert.deepEqual(pickInboxFiles(['Instagram.html', 'desktop.ini', '.WorkflowHiddenFile', 'voicemail-1.m4a', 'IMG_1.HEIC', 'a.jpg', 'clip.MOV', 'note.txt', 'x.pdf']).sort(),
    ['IMG_1.HEIC', 'Instagram.html', 'a.jpg', 'clip.MOV', 'note.txt'].sort());
});

test('stale lock after two hours', () => {
  const now = Date.parse('2026-12-01T10:00:00Z');
  assert.equal(lockIsStale(now - 119 * 60e3, now), false);
  assert.equal(lockIsStale(now - 121 * 60e3, now), true);
});

test('extracts and normalizes og:url', () => {
  const html = '<meta property="og:url" content="https://www.instagram.com/isaiahstolp_/reel/DBUl46_h3Z0/" />';
  assert.equal(extractInstaUrl(html), 'https://www.instagram.com/reel/DBUl46_h3Z0/');
  assert.equal(extractInstaUrl('<meta property="og:url" content="https://www.instagram.com/p/ABC_1-2/?igsh=x" />'), 'https://www.instagram.com/p/ABC_1-2/');
});

test('returns null without og:url', () => {
  assert.equal(extractInstaUrl('<html></html>'), null);
  assert.equal(extractInstaUrl('<meta property="og:url" content="https://example.com/x" />'), null);
});

test('a not-logged-in run is told apart from a failed one', async () => {
  const { runOutcome } = await import('../tools/inbox-watch.mjs');
  assert.equal(runOutcome(1, 'Not logged in · Please run /login'), 'login');
  assert.equal(runOutcome(0, 'done'), 'ok');
  assert.equal(runOutcome(1, 'something broke'), 'error');
  assert.equal(runOutcome(null, ''), 'error');
});
