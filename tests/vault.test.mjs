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
