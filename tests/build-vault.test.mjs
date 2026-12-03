import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildVault } from '../tools/build-vault.mjs';
import { newKeyB64, importKey, decryptJson, decryptBytes } from '../docs/js/vault-crypto.js';
import { validateIndex } from '../docs/js/vault.js';

function setup(entries) {
  const root = mkdtempSync(join(tmpdir(), 'vault-'));
  const src = join(root, 'src');
  mkdirSync(join(src, 'img'), { recursive: true });
  for (const e of entries) writeFileSync(join(src, 'img', e.file), Buffer.from(`photo-of-${e.id}`));
  writeFileSync(join(src, 'entries.json'), JSON.stringify({ entries }));
  return { root, src, out: join(root, 'out'), ids: join(root, 'ids.json') };
}
const e = (id, o = {}) => ({ id, file: `${id}.jpg`, added: '2026-12-01', kind: 'look', title: `題名-${id}`, items: [], genres: ['mode'], suit: '○', fit: '', weather: { sun: '◎', rain: '△', snow: '○' }, source: { name: 's', url: 'https://x' }, origin: 'insta', ...o });
const allFiles = (dir) => readdirSync(dir, { recursive: true }).map((f) => join(dir, f)).filter((f) => f.endsWith('.enc'));

test('writes only encrypted files', async () => {
  const p = setup([e('a'), e('b')]);
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: newKeyB64(), idsPath: p.ids, now: '2026-12-01T00:00:00Z' });
  const files = allFiles(p.out);
  assert.equal(files.length, 3);
  for (const f of files) {
    const txt = readFileSync(f).toString('utf8');
    assert.throws(() => JSON.parse(txt));
    assert.ok(!txt.includes('題名-a') && !txt.includes('photo-of-a'));
  }
});

test('index decrypts and validates', async () => {
  const p = setup([e('a', { file: 'a.webp' })]);
  const k = newKeyB64();
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: '2026-12-01T00:00:00Z' });
  const key = await importKey(k);
  const idx = validateIndex(await decryptJson(key, readFileSync(join(p.out, 'index.enc'))));
  assert.equal(idx.entries[0].title, '題名-a');
  assert.equal(idx.entries[0].mime, 'image/webp');
  assert.equal(idx.entries[0].file, undefined);
  const img = await decryptBytes(key, readFileSync(join(p.out, 'img', `${idx.entries[0].img}.enc`)));
  assert.equal(Buffer.from(img).toString(), 'photo-of-a');
});

test('ids stay the same on rebuild', async () => {
  const p = setup([e('a')]);
  const k = newKeyB64();
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't1' });
  const first = JSON.parse(readFileSync(p.ids, 'utf8')).a;
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't2' });
  assert.equal(JSON.parse(readFileSync(p.ids, 'utf8')).a, first);
  assert.match(first, /^[0-9a-f]{32}$/);
});

test('removed entries delete their .enc', async () => {
  const p = setup([e('a'), e('b')]);
  const k = newKeyB64();
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't1' });
  const bId = JSON.parse(readFileSync(p.ids, 'utf8')).b;
  writeFileSync(join(p.src, 'entries.json'), JSON.stringify({ entries: [e('a')] }));
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't2' });
  assert.equal(existsSync(join(p.out, 'img', `${bId}.enc`)), false);
  assert.equal(allFiles(p.out).length, 2);
});

test('version goes up by one', async () => {
  const p = setup([e('a')]);
  const k = newKeyB64();
  assert.equal((await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't1' })).version, 1);
  assert.equal((await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't2' })).version, 2);
});

test('a missing photo file stops the build with its name', async () => {
  const p = setup([e('a')]);
  writeFileSync(join(p.src, 'entries.json'), JSON.stringify({ entries: [e('a'), e('zz')] }));
  await assert.rejects(buildVault({ srcDir: p.src, outDir: p.out, keyB64: newKeyB64(), idsPath: p.ids, now: 't' }), /zz\.jpg/);
});

test('unchanged photos are not rewritten, a new key rewrites them', async () => {
  const p = setup([e('a')]);
  const k = newKeyB64();
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't1' });
  const id = JSON.parse(readFileSync(p.ids, 'utf8')).a;
  const f = join(p.out, 'img', `${id}.enc`);
  const before = readFileSync(f);
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't2' });
  assert.deepEqual(readFileSync(f), before);
  const k2 = newKeyB64();
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k2, idsPath: p.ids, now: 't3' });
  const after = readFileSync(f);
  assert.notDeepEqual(after, before);
  assert.equal(Buffer.from(await decryptBytes(await importKey(k2), after)).toString(), 'photo-of-a');
});

test('a replaced photo gets a new image id', async () => {
  const p = setup([e('a')]);
  const k = newKeyB64();
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't1' });
  const first = JSON.parse(readFileSync(p.ids, 'utf8')).a;
  writeFileSync(join(p.src, 'img', 'a.jpg'), Buffer.from('a better photo'));
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't2' });
  const second = JSON.parse(readFileSync(p.ids, 'utf8')).a;
  assert.notEqual(second, first);
  assert.equal(existsSync(join(p.out, 'img', `${first}.enc`)), false);
  assert.equal(Buffer.from(await decryptBytes(await importKey(k), readFileSync(join(p.out, 'img', `${second}.enc`)))).toString(), 'a better photo');
});

test('buildVault puts notes and inbox status into the index', async () => {
  const p = setup([e('a')]);
  const notes = { mode: { cautions: ['c'], base: ['b'], switch: ['s'], weather: { sun: '1', rain: '2', snow: '3' } } };
  writeFileSync(join(p.src, 'notes.json'), JSON.stringify(notes));
  const statusPath = join(p.root, 'status.json');
  writeFileSync(statusPath, JSON.stringify({ processedAt: 't', pending: 1, failed: [{ name: 'x.html', reason: 'r', tries: 1 }], needsPose: 0 }));
  const k = newKeyB64();
  await buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, statusPath, now: 't' });
  const idx = await decryptJson(await importKey(k), readFileSync(join(p.out, 'index.enc')));
  assert.deepEqual(idx.genreNotes, notes);
  assert.equal(idx.inbox.pending, 1);
});

test('clean cut-outs and the basics photos are encrypted too, and only their ids are listed', async () => {
  const p = setup([e('a', { cut: 'a.webp', seasons: ['winter'] }), e('b')]);
  mkdirSync(join(p.src, 'cut')); mkdirSync(join(p.src, 'basics'));
  writeFileSync(join(p.src, 'cut', 'a.webp'), 'cut-of-a');
  writeFileSync(join(p.src, 'basics', 't.jpg'), 'tee');
  writeFileSync(join(p.src, 'basics.json'), JSON.stringify([{ id: 'tee', name: '白T', note: 'n', imgs: ['t.jpg'] }]));
  const k = newKeyB64(), key = await importKey(k);
  const build = () => buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't' });
  await build();
  const read = async () => decryptJson(key, readFileSync(join(p.out, 'index.enc')));
  const idx = await read();
  assert.match(idx.entries[0].cutImg, /^[0-9a-f]{32}$/);
  assert.equal(idx.entries[0].cut, undefined);
  assert.equal(idx.entries[1].cutImg, undefined);
  assert.deepEqual(idx.entries[0].seasons, ['winter']);
  const img = async (id) => Buffer.from(await decryptBytes(key, readFileSync(join(p.out, 'img', `${id}.enc`)))).toString();
  assert.equal(await img(idx.entries[0].cutImg), 'cut-of-a');
  assert.equal(idx.basics[0].name, '白T');
  assert.equal(await img(idx.basics[0].imgs[0]), 'tee');
  assert.equal(allFiles(p.out).length, 5);
  await build();
  assert.equal((await read()).entries[0].cutImg, idx.entries[0].cutImg);
});

test('a missing cut-out stops the build with its name', async () => {
  const p = setup([e('a', { cut: 'gone.webp' })]);
  await assert.rejects(buildVault({ srcDir: p.src, outDir: p.out, keyB64: newKeyB64(), idsPath: p.ids, now: 't' }), /gone\.webp/);
});

test('guides go into the box, and one that names an unknown look stops the build', async () => {
  const p = setup([e('a')]);
  const k = newKeyB64(), key = await importKey(k);
  const build = () => buildVault({ srcDir: p.src, outDir: p.out, keyB64: k, idsPath: p.ids, now: 't' });
  const write = (looks) => writeFileSync(join(p.src, 'guides.json'), JSON.stringify([{ id: 'jeans', title: 't', rows: [{ n: 'バギー', with: [{ n: '細身のT' }], looks }] }]));
  write(['a']);
  await build();
  assert.deepEqual((await decryptJson(key, readFileSync(join(p.out, 'index.enc')))).guides[0].rows[0].looks, ['a']);
  write(['gone']);
  await assert.rejects(build(), /gone/);
});
