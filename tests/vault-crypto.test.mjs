import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newKeyB64, importKey, encryptBytes, decryptBytes, encryptJson, decryptJson } from '../docs/js/vault-crypto.js';

const enc = (s) => new TextEncoder().encode(s);

test('newKeyB64 makes a 43-char base64url key', () => {
  const k = newKeyB64();
  assert.match(k, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(k, newKeyB64());
});

test('round trips bytes and json', async () => {
  const key = await importKey(newKeyB64());
  const bytes = new Uint8Array([1, 2, 3, 250]);
  assert.deepEqual(await decryptBytes(key, await encryptBytes(key, bytes)), bytes);
  const obj = { a: 1, s: '黒レザー' };
  assert.deepEqual(await decryptJson(key, await encryptJson(key, obj)), obj);
});

test('same input encrypts differently twice', async () => {
  const key = await importKey(newKeyB64());
  const a = await encryptBytes(key, enc('same'));
  const b = await encryptBytes(key, enc('same'));
  assert.notDeepEqual(a, b);
  assert.notDeepEqual(a.slice(0, 12), b.slice(0, 12));
});

test('wrong key throws 鍵が合いません', async () => {
  const k1 = await importKey(newKeyB64());
  const k2 = await importKey(newKeyB64());
  const ct = await encryptBytes(k1, enc('x'));
  await assert.rejects(decryptBytes(k2, ct), /鍵が合いません/);
});

test('importKey rejects a 42-char key with 鍵の形が違います', async () => {
  await assert.rejects(importKey(newKeyB64().slice(0, 42)), /鍵の形が違います/);
  await assert.rejects(importKey('!'.repeat(43)), /鍵の形が違います/);
});

test('ciphertext does not contain the plaintext', async () => {
  const key = await importKey(newKeyB64());
  const ct = await encryptJson(key, { fit: 'ブルーベース寄りに合う' });
  const asText = new TextDecoder('utf-8', { fatal: false }).decode(ct);
  assert.ok(!asText.includes('ブルーベース'));
  assert.throws(() => JSON.parse(asText));
});
