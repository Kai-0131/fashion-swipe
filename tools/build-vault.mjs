// Builds the encrypted box (docs/data/vault/) from private/vault/entries.json and private/vault/img/,
// plus the clean cut-outs (cut/), the basics list (basics.json, basics/) and the guides (guides.json).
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
  const basics = readJsonIf(join(srcDir, 'basics.json')) ?? [];
  const guides = readJsonIf(join(srcDir, 'guides.json')) ?? [];
  const known = new Set(entries.map((e) => e.id));
  for (const id of guides.flatMap((g) => g.rows.flatMap((r) => r.looks ?? []))) if (!known.has(id)) throw new Error(`早見表のコーデがありません: ${id}`);
  const need = (dir, f) => { if (!existsSync(join(srcDir, dir, f))) throw new Error(`写真がありません: ${f}`); };
  for (const e of entries) { need('img', e.file); if (e.cut) need('cut', e.cut); }
  for (const b of basics) for (const f of b.imgs) need('basics', f);
  const ids = existsSync(idsPath) ? JSON.parse(readFileSync(idsPath, 'utf8')) : {};
  const sameKey = ids.__keyHash === keyHash(keyB64);
  const version = (ids.__version ?? 0) + 1;
  const key = await importKey(keyB64);
  mkdirSync(join(outDir, 'img'), { recursive: true });

  const out = [];
  const keep = new Set();
  const shas = ids.__sha ?? {};
  // One encrypted photo. A new or replaced photo gets a new id so phones fetch it.
  const put = async (name, path) => {
    const bytes = readFileSync(path);
    const sha = createHash('sha256').update(bytes).digest('hex');
    if (shas[name] !== sha) ids[name] = randomBytes(16).toString('hex');
    shas[name] = sha;
    keep.add(`${ids[name]}.enc`);
    const dest = join(outDir, 'img', `${ids[name]}.enc`);
    if (!sameKey || !existsSync(dest)) writeFileSync(dest, await encryptBytes(key, bytes));
    return ids[name];
  };
  for (const { file, cut, ...rest } of entries) {
    const img = await put(rest.id, join(srcDir, 'img', file));
    const entry = { ...rest, img, mime: MIME[extname(file).toLowerCase()] ?? 'image/jpeg' };
    if (cut) entry.cutImg = await put(`cut:${rest.id}`, join(srcDir, 'cut', cut));
    out.push(entry);
  }
  const basicsOut = [];
  for (const b of basics) { const imgs = []; for (const f of b.imgs) imgs.push(await put(`basic:${f}`, join(srcDir, 'basics', f))); basicsOut.push({ ...b, imgs }); }
  for (const f of readdirSync(join(outDir, 'img'))) if (!keep.has(f)) rmSync(join(outDir, 'img', f));
  writeFileSync(join(outDir, 'index.enc'), await encryptJson(key, { version, updatedAt: now, entries: out, basics: basicsOut, guides, genreNotes: readJsonIf(join(srcDir, 'notes.json')), inbox: readJsonIf(statusPath) }));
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
