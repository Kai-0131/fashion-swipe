import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newKeyB64, importKey, encryptJson, encryptBytes } from '../docs/js/vault-crypto.js';
import { validateIndex, syncVault, keyFromHash } from '../docs/js/vault.js';

const entry = (o = {}) => ({ id: 'e1', img: 'aa11', added: '2026-12-01', kind: 'look', title: 't', items: [], genres: ['mode'], suit: '○', fit: '', weather: { sun: '◎', rain: '△', snow: '○' }, source: { name: 's', url: 'https://x' }, origin: 'insta', ...o });
const index = (version, entries) => ({ version, updatedAt: '2026-12-01T00:00:00Z', entries });

function fakeKv() {
  const m = new Map();
  return { m, get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); } };
}

async function fakeSite(keyB64, idx, imgs = {}) {
  const key = await importKey(keyB64);
  const files = new Map();
  files.set('data/vault/index.enc', await encryptJson(key, idx));
  for (const [id, bytes] of Object.entries(imgs)) files.set(`data/vault/img/${id}.enc`, await encryptBytes(key, bytes));
  const calls = [];
  const fetchBytes = async (p) => { calls.push(p); if (!files.has(p)) throw new Error('404'); return files.get(p); };
  return { files, calls, fetchBytes };
}

const mimeOf = () => 'image/jpeg';

test('nokey when no key', async () => {
  const r = await syncVault({ keyB64: null, fetchBytes: async () => { throw new Error('x'); }, kv: fakeKv(), mimeOf });
  assert.equal(r.status, 'nokey');
});

test('ok stores index and fetches only missing images', async () => {
  const k = newKeyB64();
  const site = await fakeSite(k, index(1, [entry()]), { aa11: new Uint8Array([9, 9]) });
  const kv = fakeKv();
  const r1 = await syncVault({ keyB64: k, fetchBytes: site.fetchBytes, kv, mimeOf });
  assert.equal(r1.status, 'ok');
  assert.equal(r1.index.entries.length, 1);
  assert.ok(r1.images.get('aa11') instanceof Blob);
  assert.deepEqual(site.calls, ['data/vault/index.enc', 'data/vault/img/aa11.enc']);
  site.calls.length = 0;
  const r2 = await syncVault({ keyB64: k, fetchBytes: site.fetchBytes, kv, mimeOf });
  assert.equal(r2.status, 'ok');
  assert.deepEqual(site.calls, ['data/vault/index.enc']);
  assert.ok(r2.images.get('aa11') instanceof Blob);
});

test('offline falls back to stored index', async () => {
  const k = newKeyB64();
  const site = await fakeSite(k, index(1, [entry()]), { aa11: new Uint8Array([1]) });
  const kv = fakeKv();
  await syncVault({ keyB64: k, fetchBytes: site.fetchBytes, kv, mimeOf });
  const r = await syncVault({ keyB64: k, fetchBytes: async () => { throw new Error('offline'); }, kv, mimeOf });
  assert.equal(r.status, 'offline');
  assert.equal(r.index.entries[0].id, 'e1');
  assert.ok(r.images.get('aa11') instanceof Blob);
});

test('badkey keeps stored index and reports badkey', async () => {
  const k = newKeyB64();
  const site = await fakeSite(k, index(1, [entry()]), { aa11: new Uint8Array([1]) });
  const kv = fakeKv();
  await syncVault({ keyB64: k, fetchBytes: site.fetchBytes, kv, mimeOf });
  const r = await syncVault({ keyB64: newKeyB64(), fetchBytes: site.fetchBytes, kv, mimeOf });
  assert.equal(r.status, 'badkey');
  assert.equal(r.index.entries.length, 1);
  assert.equal(kv.m.get('vaultIndex').version, 1);
});

test('missing image is skipped and fetched next time', async () => {
  const k = newKeyB64();
  const site = await fakeSite(k, index(1, [entry(), entry({ id: 'e2', img: 'bb22' })]), { aa11: new Uint8Array([1]) });
  const kv = fakeKv();
  const r1 = await syncVault({ keyB64: k, fetchBytes: site.fetchBytes, kv, mimeOf });
  assert.equal(r1.status, 'ok');
  assert.equal(r1.images.has('bb22'), false);
  const key = await importKey(k);
  site.files.set('data/vault/img/bb22.enc', await encryptBytes(key, new Uint8Array([2])));
  site.calls.length = 0;
  const r2 = await syncVault({ keyB64: k, fetchBytes: site.fetchBytes, kv, mimeOf });
  assert.ok(r2.images.get('bb22') instanceof Blob);
  assert.deepEqual(site.calls, ['data/vault/index.enc', 'data/vault/img/bb22.enc']);
});

test('validateIndex rejects entries without id or genres', () => {
  assert.throws(() => validateIndex(index(1, [entry({ id: undefined })])), /箱/);
  assert.throws(() => validateIndex(index(1, [entry({ genres: 'mode' })])), /箱/);
  assert.throws(() => validateIndex({ entries: [] }), /箱/);
  assert.equal(validateIndex(index(2, [entry()])).version, 2);
});

test('keyFromHash accepts #vault/<43> and rejects others', () => {
  const k = newKeyB64();
  assert.equal(keyFromHash(`#vault/${k}`), k);
  assert.equal(keyFromHash(`#vault/${k.slice(1)}`), null);
  assert.equal(keyFromHash('#library'), null);
  assert.equal(keyFromHash(''), null);
});

test('keyFromText takes a pasted setup link or a bare key', async () => {
  const { keyFromText } = await import('../docs/js/vault.js');
  const k = newKeyB64();
  assert.equal(keyFromText(`https://example.github.io/fashion-swipe/#vault/${k}`), k);
  assert.equal(keyFromText(`  ${k}\n`), k);
  assert.equal(keyFromText(`#vault/${k}`), k);
  assert.equal(keyFromText(k.slice(2)), null);
  assert.equal(keyFromText(''), null);
});

test('first sync fetches photos a few at a time', async () => {
  const k = newKeyB64();
  const imgs = {}; const entries = [];
  for (let i = 0; i < 20; i++) { imgs[`i${i}`] = new Uint8Array([i]); entries.push(entry({ id: `e${i}`, img: `i${i}` })); }
  const site = await fakeSite(k, index(1, entries), imgs);
  let inFlight = 0, peak = 0;
  const fetchBytes = async (p) => { inFlight++; peak = Math.max(peak, inFlight); await new Promise((r) => setTimeout(r, 5)); inFlight--; return site.fetchBytes(p); };
  const r = await syncVault({ keyB64: k, fetchBytes, kv: fakeKv(), mimeOf });
  assert.equal(r.images.size, 20);
  assert.ok(peak > 1 && peak <= 6, `peak ${peak}`);
});

test('validateIndex keeps genreNotes and inbox', () => {
  const notes = { mode: { cautions: ['a'], base: [], switch: [], weather: { sun: 's', rain: 'r', snow: 'n' } } };
  const inbox = { processedAt: '2026-12-01T00:00:00Z', pending: 0, failed: [], needsPose: 0 };
  const r = validateIndex({ ...index(1, [entry()]), genreNotes: notes, inbox });
  assert.deepEqual(r.genreNotes, notes);
  assert.deepEqual(r.inbox, inbox);
});

test('validateIndex drops a non-object genreNotes', () => {
  const r = validateIndex({ ...index(1, [entry()]), genreNotes: 'x', inbox: [] });
  assert.equal(r.genreNotes, null);
  assert.equal(r.inbox, null);
});

test('cut-outs and basics photos are fetched after the outfits, with their own type', async () => {
  const k = newKeyB64();
  const idx = { ...index(3, [entry({ cutImg: 'cc33' }), entry({ id: 'e2', img: 'bb22' })]), basics: [{ id: 'tee', name: 'T', imgs: ['dd44'] }] };
  const one = new Uint8Array([1]);
  const site = await fakeSite(k, idx, { aa11: one, bb22: one, cc33: one, dd44: one });
  const r = await syncVault({ keyB64: k, fetchBytes: site.fetchBytes, kv: fakeKv(), mimeOf });
  assert.deepEqual([...r.images.keys()].sort(), ['aa11', 'bb22', 'cc33', 'dd44']);
  assert.equal(r.images.get('cc33').type, 'image/webp');
  assert.equal(r.images.get('dd44').type, 'image/jpeg');
  assert.ok(site.calls.indexOf('data/vault/img/bb22.enc') < site.calls.indexOf('data/vault/img/cc33.enc'));
  assert.equal(r.index.basics[0].id, 'tee');
});

test('a box without basics, or with broken ones, still opens', () => {
  assert.deepEqual(validateIndex(index(1, [entry()])).basics, []);
  assert.deepEqual(validateIndex({ ...index(1, [entry()]), basics: [{ id: 'x' }, { id: 'tee', name: 'T', imgs: ['a'] }] }).basics.map((b) => b.id), ['tee']);
});

test('storedVault gives what the phone already has, without the network', async () => {
  const { storedVault } = await import('../docs/js/vault.js');
  const k = newKeyB64();
  const site = await fakeSite(k, index(1, [entry()]), { aa11: new Uint8Array([1]) });
  const kv = fakeKv();
  assert.deepEqual([(await storedVault(kv)).index, (await storedVault(kv)).status], [null, 'loading']);
  await syncVault({ keyB64: k, fetchBytes: site.fetchBytes, kv, mimeOf });
  const r = await storedVault(kv);
  assert.equal(r.index.entries.length, 1);
  assert.ok(r.images.get('aa11') instanceof Blob);
});

test('a box keeps its guides, drops broken ones, and opens without any', () => {
  assert.deepEqual(validateIndex(index(1, [entry()])).guides, []);
  const good = { id: 'colors', title: '色', rows: [{ n: '黒', with: [{ n: '赤' }] }, { n: '紺' }, null, { with: [] }] };
  const r = validateIndex({ ...index(1, [entry()]), guides: [good, { id: 'x', title: 'y' }, { title: 'z', rows: [] }, null] }).guides;
  assert.deepEqual(r.map((g) => g.id), ['colors']);
  assert.deepEqual(r[0].rows, [{ n: '黒', with: [{ n: '赤' }] }]);
});
