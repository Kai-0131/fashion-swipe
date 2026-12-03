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

test('collectFiles gives every file a unique work name and takes only links from the Shortcuts root', async () => {
  const { collectFiles } = await import('../tools/inbox-watch.mjs');
  const got = collectFiles([
    { dir: 'ROOT', rootOnlyLinks: true, names: ['Instagram.html', 'IMG_1.jpg', 'voicemail.m4a', 'link.txt'] },
    { dir: 'SUB', names: ['Instagram.html', 'IMG_2.HEIC'] },
  ], 'S');
  assert.deepEqual(got.map((f) => [f.dir, f.name]), [['ROOT', 'Instagram.html'], ['ROOT', 'link.txt'], ['SUB', 'Instagram.html'], ['SUB', 'IMG_2.HEIC']]);
  assert.equal(new Set(got.map((f) => f.workName)).size, 4);
  assert.ok(got.every((f) => f.workName.startsWith('S-') && f.workName.endsWith(f.name)));
});

test('urlFromText finds an instagram link in shared text', async () => {
  const { urlFromText } = await import('../tools/inbox-watch.mjs');
  assert.equal(urlFromText('look https://www.instagram.com/reel/AbC_1/?igsh=xyz nice'), 'https://www.instagram.com/reel/AbC_1/');
  assert.equal(urlFromText('https://example.com/a'), 'https://example.com/a');
  assert.equal(urlFromText('no link'), null);
});

test('alreadyHave compares posts by their id, not the exact text', async () => {
  const { alreadyHave } = await import('../tools/inbox-watch.mjs');
  const entries = [{ source: { url: 'https://www.instagram.com/isaiahstolp_/reel/DBUl46_h3Z0/' } }];
  assert.equal(alreadyHave('https://www.instagram.com/reel/DBUl46_h3Z0/', entries), true);
  assert.equal(alreadyHave('https://www.instagram.com/reel/OTHER/', entries), false);
});

test('ogImage reads the cover address', async () => {
  const { ogImage } = await import('../tools/inbox-watch.mjs');
  assert.equal(ogImage('<meta property="og:image" content="https://x.cdn/a.jpg?a=1&amp;b=2" />'), 'https://x.cdn/a.jpg?a=1&b=2');
  assert.equal(ogImage('<html>'), null);
});

test('validEntry accepts only well-formed entries with known genres', async () => {
  const { validEntry } = await import('../tools/inbox-watch.mjs');
  const ok = { file: 'a.jpg', kind: 'look', title: 't', items: ['x'], genres: ['mode'], suit: '◎', fit: '', weather: { sun: '◎', rain: '△', snow: '○' } };
  const ids = ['mode', 'y2k'];
  assert.equal(validEntry(ok, ids), true);
  assert.equal(validEntry({ ...ok, genres: ['nope'] }, ids), false);
  assert.equal(validEntry({ ...ok, genres: [] }, ids), false);
  assert.equal(validEntry({ ...ok, kind: 'item' }, ids), false);
  assert.equal(validEntry({ ...ok, kind: 'item', itemKind: 'accessory' }, ids), true);
  assert.equal(validEntry({ ...ok, suit: 'great' }, ids), false);
  assert.equal(validEntry({ ...ok, file: '../../x.jpg' }, ids), false);
});

test('boxHash ignores the processing time', async () => {
  const { boxHash } = await import('../tools/inbox-watch.mjs');
  const a = boxHash('E', { processedAt: 't1', failed: [], needsPose: 0 });
  assert.equal(a, boxHash('E', { processedAt: 't2', failed: [], needsPose: 0 }));
  assert.notEqual(a, boxHash('E2', { processedAt: 't1', failed: [], needsPose: 0 }));
  assert.notEqual(a, boxHash('E', { processedAt: 't1', failed: [{ name: 'x' }], needsPose: 0 }));
});

test('originalName strips only the work prefix', async () => {
  const { originalName } = await import('../tools/inbox-watch.mjs');
  assert.equal(originalName('2026-12-01T09-34-03-142Z-0-3-Instagram.html'), 'Instagram.html');
  assert.equal(originalName('2026-12-01T09-34-03-142Z-1-0-IMG-2026-12-01.jpg'), 'IMG-2026-12-01.jpg');
  assert.equal(originalName('Instagram.html'), 'Instagram.html');
});

test('running out of usage waits like a sign-out', async () => {
  const { runOutcome } = await import('../tools/inbox-watch.mjs');
  assert.equal(runOutcome(1, "You're out of usage credits. Switch to another model"), 'limit');
  assert.equal(runOutcome(1, 'Claude usage limit reached'), 'limit');
});

test('the numbered sheet can never be saved as an outfit photo', async () => {
  const { pickable } = await import('../tools/inbox-watch.mjs');
  const it = { pictures: ['w.sheet.jpg', 'w.f01.jpg', 'w.f02.jpg'], sheet: 'w.sheet.jpg' };
  assert.deepEqual(pickable(it), ['w.f01.jpg', 'w.f02.jpg']);
  assert.deepEqual(pickable({ pictures: ['a.jpg'] }), ['a.jpg']);
});

test('the sorting AI runs on the free sign-in, never on a paid API key left in Windows', async () => {
  const { claudeEnv } = await import('../tools/inbox-watch.mjs');
  const env = claudeEnv({ PATH: 'p', ANTHROPIC_API_KEY: 'sk-x', ANTHROPIC_AUTH_TOKEN: 't', USERPROFILE: 'u' });
  assert.deepEqual(env, { PATH: 'p', USERPROFILE: 'u' });
});

test('an empty paid balance waits instead of using up tries', async () => {
  const { runOutcome } = await import('../tools/inbox-watch.mjs');
  assert.equal(runOutcome(1, 'Credit balance is too low'), 'limit');
});

test('git is called without a shell, so the commit message is not split at spaces', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../tools/inbox-watch.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /runShell\('git'/);
});

test('the source shows as name「short caption」, without hashtags or line breaks', async () => {
  const { sourceLabel } = await import('../tools/inbox-watch.mjs');
  assert.equal(sourceLabel('Tomas Grunwaldt on Instagram: "Color combo para tus outfits Pt.3 Seguime para ms inspo \n\n#streetwear #colorcombo"'), 'Tomas Grunwaldt「Color combo para tus outfits Pt.3…」');
  assert.equal(sourceLabel('Faizan Dhankwala on Instagram: "Outfits of The Week Part 12! #fashion #viral"'), 'Faizan Dhankwala「Outfits of The Week Part 12!」');
  assert.equal(sourceLabel('Someone on Instagram: "#ootd #fit"'), 'Someone');
  assert.equal(sourceLabel(''), 'Instagram');
  assert.equal(sourceLabel('Plain title'), 'Plain title');
});

test('several outfits from one post are numbered 1/N … N/N', async () => {
  const { numbered } = await import('../tools/inbox-watch.mjs');
  assert.equal(numbered('A「x」', 0, 1), 'A「x」');
  assert.equal(numbered('A「x」', 1, 4), 'A「x」 2/4');
});

test('makeEntry keeps known seasons, colours and basics of a look and drops the rest', async () => {
  const { makeEntry } = await import('../tools/inbox-watch.mjs');
  const e = { kind: 'look', title: 't', items: ['x'], genres: ['mode'], suit: '◎', seasons: ['winter', 'nope'], colors: ['黒', 'デニム', '白'], basics: ['tee-white', 'hat'] };
  const extra = { id: 'i1', file: 'i1.jpg', added: '2026-12-02', name: 'n', url: 'u', needsPose: true, basicIds: ['tee-white'] };
  const out = makeEntry(e, extra);
  assert.deepEqual([out.seasons, out.bands.map((b) => b.n), out.basics], [['winter'], ['黒', 'デニム', '白'], ['tee-white']]);
  assert.deepEqual([out.id, out.file, out.origin, out.needsPose, out.source], ['i1', 'i1.jpg', 'insta', true, { name: 'n', url: 'u' }]);
  const item = makeEntry({ ...e, kind: 'item', itemKind: 'top' }, { ...extra, needsPose: false });
  assert.equal(item.itemKind, 'top');
  assert.ok(!('seasons' in item) && !('bands' in item) && !('needsPose' in item));
});
