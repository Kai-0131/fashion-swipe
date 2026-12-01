// The private box: an encrypted list of collected outfits and their photos, served next to the site.
// Kept on the phone under the keys vaultIndex and vimg:<id>. Nothing stored is removed when a sync fails.
import { importKey, decryptJson, decryptBytes } from './vault-crypto.js';

const INDEX_PATH = 'data/vault/index.enc';
const imgPath = (id) => `data/vault/img/${id}.enc`;
const BAD = '箱の中身の形が違います。';

export function validateIndex(obj) {
  if (!obj || typeof obj.version !== 'number' || !Array.isArray(obj.entries)) throw new Error(BAD);
  for (const e of obj.entries) {
    if (!e || typeof e.id !== 'string' || typeof e.img !== 'string' || !Array.isArray(e.genres)) throw new Error(BAD);
  }
  const plain = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : null);
  return { version: obj.version, updatedAt: obj.updatedAt ?? null, entries: obj.entries, genreNotes: plain(obj.genreNotes), inbox: plain(obj.inbox) };
}

export const isVaultHash = (hash) => typeof hash === 'string' && hash.startsWith('#vault/');

export function keyFromHash(hash) {
  if (!isVaultHash(hash)) return null;
  const k = hash.slice('#vault/'.length);
  return /^[A-Za-z0-9_-]{43}$/.test(k) ? k : null;
}

// A pasted setup link or the bare key (for the home-screen app, which cannot receive a tapped link).
export function keyFromText(text) {
  const t = String(text ?? '').trim();
  const k = t.includes('#vault/') ? t.slice(t.indexOf('#vault/') + '#vault/'.length) : t;
  return /^[A-Za-z0-9_-]{43}$/.test(k) ? k : null;
}

const PARALLEL = 4;

async function storedImages(kv, index) {
  const images = new Map();
  for (const e of index?.entries ?? []) {
    const b = await kv.get(`vimg:${e.img}`);
    if (b) images.set(e.img, b);
  }
  return images;
}

export async function syncVault({ keyB64, fetchBytes, kv, mimeOf }) {
  const stored = (await kv.get('vaultIndex')) ?? null;
  const fallback = async (status) => ({ status, index: stored, images: await storedImages(kv, stored) });
  if (!keyB64) return fallback('nokey');

  let key;
  try { key = await importKey(keyB64); } catch { return fallback('badkey'); }

  let raw;
  try { raw = await fetchBytes(INDEX_PATH); } catch { return fallback('offline'); }

  let index;
  try { index = validateIndex(await decryptJson(key, raw)); } catch { return fallback('badkey'); }

  const missing = [];
  for (const e of index.entries) if (!(await kv.get(`vimg:${e.img}`))) missing.push(e);
  const worker = async () => {
    for (let e = missing.shift(); e; e = missing.shift()) {
      try {
        const bytes = await decryptBytes(key, await fetchBytes(imgPath(e.img)));
        await kv.set(`vimg:${e.img}`, new Blob([bytes], { type: mimeOf(e) }));
      } catch { /* not there yet; tried again next time */ }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  await kv.set('vaultIndex', index);
  return { status: 'ok', index, images: await storedImages(kv, index) };
}
