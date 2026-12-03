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
  const basics = (Array.isArray(obj.basics) ? obj.basics : []).filter((b) => b && typeof b.id === 'string' && typeof b.name === 'string' && Array.isArray(b.imgs));
  const guides = (Array.isArray(obj.guides) ? obj.guides : []).filter((g) => g && typeof g.id === 'string' && typeof g.title === 'string' && Array.isArray(g.rows))
    .map((g) => ({ ...g, rows: g.rows.filter((r) => r && typeof r.n === 'string' && Array.isArray(r.with)) }));
  return { version: obj.version, updatedAt: obj.updatedAt ?? null, entries: obj.entries, basics, guides, genreNotes: plain(obj.genreNotes), inbox: plain(obj.inbox) };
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

// Every photo the box lists. Outfit photos come first, so the library fills before the cut-outs arrive.
function photosOf(index, mimeOf) {
  const entries = index?.entries ?? [];
  return [
    ...entries.map((e) => ({ img: e.img, type: mimeOf?.(e) })),
    ...entries.filter((e) => typeof e.cutImg === 'string').map((e) => ({ img: e.cutImg, type: 'image/webp' })),
    ...(index?.basics ?? []).flatMap((b) => b.imgs).map((img) => ({ img, type: 'image/jpeg' })),
  ];
}

async function storedImages(kv, index) {
  const images = new Map();
  for (const { img } of photosOf(index)) {
    const b = await kv.get(`vimg:${img}`);
    if (b) images.set(img, b);
  }
  return images;
}

// What the phone already has, shown while the box is being checked.
export async function storedVault(kv) {
  const index = (await kv.get('vaultIndex')) ?? null;
  return { status: 'loading', index, images: await storedImages(kv, index) };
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
  for (const p of photosOf(index, mimeOf)) if (!(await kv.get(`vimg:${p.img}`))) missing.push(p);
  const worker = async () => {
    for (let p = missing.shift(); p; p = missing.shift()) {
      try {
        const bytes = await decryptBytes(key, await fetchBytes(imgPath(p.img)));
        await kv.set(`vimg:${p.img}`, new Blob([bytes], { type: p.type }));
      } catch { /* not there yet; tried again next time */ }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  await kv.set('vaultIndex', index);
  return { status: 'ok', index, images: await storedImages(kv, index) };
}
