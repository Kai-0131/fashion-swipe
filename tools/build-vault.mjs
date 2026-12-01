// Builds the encrypted box (docs/data/vault/) from private/vault/entries.json and private/vault/img/.
// Usage: node tools/build-vault.mjs [--new-key]
// The key lives in private/vault.key (never committed). Photos already encrypted with the same key are left as they are.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, extname } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { newKeyB64, importKey, encryptBytes, encryptJson } from '../docs/js/vault-crypto.js';

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png' };
const keyHash = (k) => createHash('sha256').update(k).digest('hex').slice(0, 16);

const readJsonIf = (p) => (p && existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);

export async function buildVault({ srcDir, outDir, keyB64, idsPath, statusPath = null, now = new Date().toISOString() }) {
  const { entries } = JSON.parse(readFileSync(join(srcDir, 'entries.json'), 'utf8'));
  for (const e of entries) if (!existsSync(join(srcDir, 'img', e.file))) throw new Error(`写真がありません: ${e.file}`);
  const ids = existsSync(idsPath) ? JSON.parse(readFileSync(idsPath, 'utf8')) : {};
  const sameKey = ids.__keyHash === keyHash(keyB64);
  const version = (ids.__version ?? 0) + 1;
  const key = await importKey(keyB64);
  mkdirSync(join(outDir, 'img'), { recursive: true });

  const out = [];
  const keep = new Set();
  const shas = ids.__sha ?? {};
  for (const { file, ...rest } of entries) {
    const sha = createHash('sha256').update(readFileSync(join(srcDir, 'img', file))).digest('hex');
    if (shas[rest.id] !== sha) ids[rest.id] = randomBytes(16).toString('hex'); // new or replaced photo: new id so phones fetch it
    shas[rest.id] = sha;
    const img = ids[rest.id];
    keep.add(`${img}.enc`);
    const dest = join(outDir, 'img', `${img}.enc`);
    if (!sameKey || !existsSync(dest)) writeFileSync(dest, await encryptBytes(key, readFileSync(join(srcDir, 'img', file))));
    out.push({ ...rest, img, mime: MIME[extname(file).toLowerCase()] ?? 'image/jpeg' });
  }
  for (const f of readdirSync(join(outDir, 'img'))) if (!keep.has(f)) rmSync(join(outDir, 'img', f));
  writeFileSync(join(outDir, 'index.enc'), await encryptJson(key, { version, updatedAt: now, entries: out, genreNotes: readJsonIf(join(srcDir, 'notes.json')), inbox: readJsonIf(statusPath) }));
  writeFileSync(idsPath, JSON.stringify({ ...ids, __version: version, __keyHash: keyHash(keyB64), __sha: shas }, null, 1));
  return { version, count: out.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const keyPath = 'private/vault.key';
  let keyB64 = existsSync(keyPath) ? readFileSync(keyPath, 'utf8').trim() : null;
  if (!keyB64 || process.argv.includes('--new-key')) { keyB64 = newKeyB64(); writeFileSync(keyPath, keyB64); console.log('新しい鍵を作りました (private/vault.key)。設定用リンクを送り直してください。'); }
  const r = await buildVault({ srcDir: 'private/vault', outDir: 'docs/data/vault', keyB64, idsPath: 'private/vault/ids.json', statusPath: 'private/inbox/status.json' });
  console.log(`箱を作りました: 版 ${r.version}、${r.count} 件`);
}
