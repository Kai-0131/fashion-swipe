// Watches the iPhone "send to clothes" inbox. Does nothing (and calls no AI) when it is empty.
// Fixed code does everything that touches files, the network and git. The AI only looks at prepared
// pictures in a work folder outside the project and writes result.json there; this script checks it.
// Settings: private/inbox/config.json = { dirs: [{ dir, rootOnlyLinks? }], workRoot, claude, ffmpeg }
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, copyFileSync, rmSync, renameSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { validLookData } from '../docs/js/look-data.js';

const HANDLED = new Set(['.html', '.htm', '.jpg', '.jpeg', '.png', '.heic', '.mov', '.mp4', '.txt']);
const LINKS = new Set(['.html', '.htm', '.txt']);
const STALE_MS = 2 * 3600 * 1000;
const MAX_TRIES = 3;
const KINDS = new Set(['top', 'bottom', 'outer', 'shoes', 'accessory', 'other']);
const SUITS = new Set(['◎', '○', '△', null]);

export const pickInboxFiles = (names) => names.filter((n) => !n.startsWith('.') && n.toLowerCase() !== 'desktop.ini' && HANDLED.has(extname(n).toLowerCase()));
export const lockIsStale = (lockMtimeMs, nowMs) => nowMs - lockMtimeMs > STALE_MS;

const postId = (url) => /instagram\.com\/(?:[^/?#]+\/)?(reel|p)\/([A-Za-z0-9_-]+)/.exec(url ?? '');
export function extractInstaUrl(html) {
  const m = /<meta\s+property="og:url"\s+content="([^"]+)"/i.exec(html ?? '');
  const id = m && postId(m[1]);
  return id ? `https://www.instagram.com/${id[1]}/${id[2]}/` : null;
}
export function urlFromText(text) {
  const m = /https?:\/\/\S+/.exec(text ?? '');
  if (!m) return null;
  const id = postId(m[0]);
  return id ? `https://www.instagram.com/${id[1]}/${id[2]}/` : m[0];
}
export function ogImage(html) {
  const m = /<meta\s+property="og:image"\s+content="([^"]+)"/i.exec(html ?? '');
  return m ? m[1].replace(/&amp;/g, '&') : null;
}
const ogTitle = (html) => (/<meta\s+property="og:title"\s+content="([^"]+)"/i.exec(html ?? '')?.[1] ?? '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x[0-9a-f]+;/gi, '').trim();

// "Name on Instagram: \"caption #tags\"" → Name「first words of the caption」 (hashtags and line breaks dropped).
export function sourceLabel(title) {
  const m = /^(.*?) on Instagram:\s*"([\s\S]*)$/.exec(title ?? '');
  if (!m) return (title ?? '').trim() || 'Instagram';
  let cap = m[2].replace(/"\s*$/, '').split('\n').map((l) => l.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim()).find(Boolean) ?? '';
  if (cap.length > 34) { const cut = cap.slice(0, 35).lastIndexOf(' '); cap = `${cap.slice(0, cut > 0 ? cut : 34)}…`; }
  return cap ? `${m[1].trim()}「${cap}」` : m[1].trim();
}
export const numbered = (name, i, n) => (n > 1 ? `${name} ${i + 1}/${n}` : name);

export function alreadyHave(url, entries) {
  const id = postId(url)?.[2];
  return entries.some((e) => (id ? postId(e.source?.url)?.[2] === id : e.source?.url === url));
}

// Every file gets its own work name, so two "Instagram.html" never overwrite each other.
export function collectFiles(listings, stamp) {
  const out = [];
  listings.forEach((l, i) => {
    for (const name of pickInboxFiles(l.names)) {
      if (l.rootOnlyLinks && !LINKS.has(extname(name).toLowerCase())) continue;
      out.push({ dir: l.dir, name, workName: `${stamp}-${i}-${out.length}-${name}` });
    }
  });
  return out;
}

export const originalName = (workName) => workName.replace(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-\d+-\d+-/, '');

export function validEntry(e, genreIds) {
  if (!e || typeof e.file !== 'string' || e.file !== basename(e.file)) return false;
  if (e.kind !== 'look' && e.kind !== 'item') return false;
  if (e.kind === 'item' && !KINDS.has(e.itemKind)) return false;
  if (!Array.isArray(e.genres) || !e.genres.length || e.genres.length > 3 || !e.genres.every((g) => genreIds.includes(g))) return false;
  if (!SUITS.has(e.suit ?? null)) return false;
  return typeof e.title === 'string' && Array.isArray(e.items);
}

// One saved entry from what the AI wrote. Season, colours and basics belong to whole looks only.
export function makeEntry(e, { id, file, added, name, url, needsPose, basicIds }) {
  const entry = { id, file, added, kind: e.kind, title: e.title, items: e.items, genres: e.genres, suit: e.suit ?? null, fit: e.fit ?? '', weather: e.weather ?? null, source: { name, url }, origin: 'insta' };
  if (e.kind === 'item') entry.itemKind = e.itemKind;
  else Object.assign(entry, validLookData(e, basicIds));
  if (needsPose) entry.needsPose = true;
  return entry;
}

// Pictures the AI may choose as the saved photo (never the numbered overview sheet).
export const pickable = (it) => it.pictures.filter((p) => p !== it.sheet);

// What the phone would see changes only when entries, notes or the visible inbox state change.
export function boxHash(contentText, status) {
  const core = { failed: status.failed ?? [], needsPose: status.needsPose ?? 0, manual: status.manual ?? 0, needsLogin: !!status.needsLogin };
  return createHash('sha256').update(contentText).update(JSON.stringify(core)).digest('hex');
}

export function runOutcome(code, output) {
  if (/Not logged in|Please run \/login/i.test(output ?? '')) return 'login';
  if (/out of usage|usage limit|credit balance is too low/i.test(output ?? '')) return 'limit';
  return code === 0 ? 'ok' : 'error';
}

// The sorting AI must use the free claude.ai sign-in: a paid API key in the environment would win over it.
export const claudeEnv = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => k !== 'ANTHROPIC_API_KEY' && k !== 'ANTHROPIC_AUTH_TOKEN'));

const readJson = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const writeJson = (p, v) => writeFileSync(p, JSON.stringify(v, null, 1));
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });
const runShell = (cmd, args, opts = {}) => run(cmd, args, { shell: process.platform === 'win32', ...opts }); // .cmd launchers (npm, claude) only; git is a real program and must not go through a shell

async function main() {
  const root = 'private/inbox';
  const cfg = readJson(join(root, 'config.json'), null);
  if (!cfg) { console.error('private/inbox/config.json がありません'); process.exit(1); }
  const dirs = { failed: join(root, 'failed'), done: join(root, 'done'), manual: join(root, 'manual'), logs: join(root, 'logs'), work: join(root, 'work') };
  for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true });
  const status = readJson(join(root, 'status.json'), {});
  const tries = readJson(join(root, 'tries.json'), {});
  const reasons = readJson(join(root, 'reasons.json'), {});
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');

  const lock = join(root, 'lock');
  if (existsSync(lock)) { if (!lockIsStale(statSync(lock).mtimeMs, Date.now())) return; rmSync(lock); }

  // Files left in a work folder by a crash go back to the retry queue.
  for (const w of readdirSync(dirs.work)) for (const n of pickInboxFiles(readdirSync(join(dirs.work, w)))) renameSync(join(dirs.work, w, n), join(dirs.failed, n));

  const listings = cfg.dirs.filter((d) => existsSync(d.dir)).map((d) => ({ ...d, names: readdirSync(d.dir) }));
  const incoming = collectFiles(listings, stamp);
  const retries = pickInboxFiles(readdirSync(dirs.failed)).filter((n) => (tries[n] ?? 0) < MAX_TRIES).map((n) => ({ dir: dirs.failed, name: n, workName: n }));
  if (!incoming.length && !retries.length && !status.unpublished) return; // nothing to do: no AI call, no git

  writeFileSync(lock, new Date().toISOString());
  const log = [];
  try {
    const entriesPath = 'private/vault/entries.json';
    const vault = readJson(entriesPath, { entries: [] });
    const genreIds = readJson('config/genres.json', { genres: [] }).genres.map((g) => g.id);
    const stage = join(cfg.workRoot, stamp);
    const keep = join(dirs.work, stamp); // copies kept inside the project until this run ends
    mkdirSync(stage, { recursive: true });
    mkdirSync(keep, { recursive: true });

    // Copy first (this also makes iCloud download the file), remove the original only after the copy worked.
    const files = [];
    for (const f of [...incoming, ...retries]) {
      try { copyFileSync(join(f.dir, f.name), join(keep, f.workName)); rmSync(join(f.dir, f.name)); files.push(f.workName); }
      catch (e) { log.push(`コピーできなかった (次の回にもう一度): ${f.name} ${e.message}`); }
    }

    const fail = (w, reason, countTry = true) => { if (countTry) tries[w] = (tries[w] ?? 0) + 1; reasons[w] = reason; renameSync(join(keep, w), join(dirs.failed, w)); };
    const done = (w) => { renameSync(join(keep, w), join(dirs.done, w)); delete tries[w]; delete reasons[w]; };

    // Prepare pictures for the AI with fixed code.
    const items = [];
    for (const w of files) {
      const ext = extname(w).toLowerCase();
      const src = join(keep, w);
      try {
        if (ext === '.html' || ext === '.htm' || ext === '.txt') {
          const text = readFileSync(src, 'utf8');
          const url = ext === '.txt' ? urlFromText(text) : extractInstaUrl(text);
          if (!url) { fail(w, '投稿の住所が見つからない'); continue; }
          if (alreadyHave(url, vault.entries)) { done(w); log.push(`もう入っている: ${url}`); continue; }
          const cover = ext === '.txt' ? null : ogImage(text);
          const isReel = /\/reel\//.test(url);
          // A bare link (a .txt) has no cover; a reel can still go on from its own frames.
          if (!cover && !isReel) { renameSync(src, join(dirs.manual, w)); log.push(`表紙が無いので会話で処理: ${url}`); continue; }
          let pic = null;
          if (cover) {
            const res = await fetch(cover);
            if (!res.ok) { fail(w, `表紙が取れない (${res.status})`); continue; }
            pic = `${w}.cover.jpg`;
            writeFileSync(join(stage, pic), Buffer.from(await res.arrayBuffer()));
          }
          const sourceName = sourceLabel(ogTitle(text));
          if (isReel) {
            // Still moments from the reel itself (signed-out throwaway browser, fixed code). If that fails, the cover waits for a pose.
            const r = run(process.execPath, ['tools/reel-frames.mjs', url, stage, w], { timeout: 6 * 60 * 1000, maxBuffer: 1 << 24, env: { ...process.env, ...(cfg.edge ? { EDGE: cfg.edge } : {}) } });
            let got = null;
            try { got = r.status === 0 ? JSON.parse(r.stdout) : null; } catch {}
            if (got?.frames?.length) { items.push({ work: w, pictures: [got.sheet, ...got.frames.map((f) => f.file)], sheet: got.sheet, url, sourceName, needsPose: false }); continue; }
            if (!pic) { renameSync(src, join(dirs.manual, w)); log.push(`リールのコマが取れず、表紙も無いので会話で処理: ${url} ${(r.stderr ?? '').trim().slice(0, 200)}`); continue; }
            log.push(`リールのコマが取れず表紙で入れる: ${url} ${(r.stderr ?? '').trim().slice(0, 200)}`);
          }
          items.push({ work: w, pictures: [pic], url, sourceName, needsPose: /\/reel\//.test(url) });
        } else if (ext === '.heic') {
          const pic = `${w}.jpg`;
          const r = run(cfg.ffmpeg, ['-v', 'error', '-y', '-i', src, join(stage, pic)]);
          if (r.status !== 0) { fail(w, 'heic を変換できない'); continue; }
          items.push({ work: w, pictures: [pic], url: '', sourceName: '共有した写真', needsPose: false });
        } else if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
          copyFileSync(src, join(stage, w));
          items.push({ work: w, pictures: [w], url: '', sourceName: '共有した写真', needsPose: false });
        } else if (ext === '.mov' || ext === '.mp4') {
          const r = run(process.execPath, ['tools/video-poses.mjs', src, stage], { env: { ...process.env, FFMPEG: cfg.ffmpeg }, maxBuffer: 1 << 26 });
          const looks = r.status === 0 ? JSON.parse(r.stdout) : null;
          if (!looks?.length) { fail(w, '動画からコマを切り出せない'); continue; }
          items.push({ work: w, pictures: looks.flatMap((l) => l.picks.map((p) => basename(p.file))), url: '', sourceName: '共有した動画', needsPose: false, looks: looks.length });
        }
      } catch (e) { fail(w, `準備で止まった: ${e.message}`); }
    }

    let outcome = 'ok';
    if (items.length) {
      writeJson(join(stage, 'items.json'), items.map(({ work, pictures, looks, sheet }) => (sheet ? { item: work, sheet, pictures: pictures.filter((p) => p !== sheet) } : { item: work, pictures, looks: looks ?? 1 })));
      const prompt = `${readFileSync(join(root, 'prompt.md'), 'utf8')}\n\n系統の id: ${genreIds.join(' / ')}\n`;
      const r = runShell(cfg.claude, ['-p', '--model', cfg.model ?? 'sonnet', '--no-chrome', '--setting-sources', 'project', '--permission-mode', 'acceptEdits',
        '--allowedTools', '"Read Write"', '--disallowedTools', '"Bash Edit WebFetch WebSearch NotebookEdit Task mcp__claude-in-chrome"', '--output-format', 'text'],
      { input: prompt, cwd: stage, timeout: 30 * 60 * 1000, env: claudeEnv(process.env) });
      writeFileSync(join(dirs.logs, `${stamp}.log`), `exit ${r.status}\n${r.stdout ?? ''}\n${r.stderr ?? ''}`);
      outcome = runOutcome(r.status, `${r.stdout ?? ''}${r.stderr ?? ''}`);
      const result = readJson(join(stage, 'result.json'), { items: [] });
      const byItem = Object.fromEntries((result.items ?? []).map((x) => [x.item, x]));
      const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const basicIds = readJson('private/vault/basics.json', []).map((b) => b.id);
      for (const it of items) {
        const res = byItem[it.work];
        // A written result wins over words in the AI's reply.
        if (!res && outcome === 'login') { fail(it.work, 'パソコンの Claude のログインが必要 (待機中)', false); continue; }
        if (!res && outcome === 'limit') { fail(it.work, 'Claude の使える量が尽きた (回復したら次の回に処理)', false); continue; }
        const good = (res?.entries ?? []).filter((e) => validEntry(e, genreIds) && pickable(it).includes(e.file));
        if (!res?.ok || !good.length) { fail(it.work, res?.reason ?? '振り分けの結果が無いか形が違う'); continue; }
        for (const [k, e] of good.entries()) {
          const id = `${day}-inbox-${createHash('sha1').update(it.work + e.file).digest('hex').slice(0, 8)}`;
          const file = `${id}.jpg`;
          if (extname(e.file).toLowerCase() === '.png') run(cfg.ffmpeg, ['-v', 'error', '-y', '-i', join(stage, e.file), join('private/vault/img', file)]);
          else copyFileSync(join(stage, e.file), join('private/vault/img', file));
          const entry = makeEntry(e, { id, file, added: new Date().toISOString().slice(0, 10), name: numbered(it.sourceName, k, good.length), url: it.url, needsPose: it.needsPose, basicIds });
          vault.entries.push(entry);
        }
        done(it.work);
      }
      writeJson(entriesPath, vault);
    }
    rmSync(stage, { recursive: true, force: true });
    rmSync(keep, { recursive: true, force: true });

    // What the app shows about the inbox.
    const failedNow = pickInboxFiles(readdirSync(dirs.failed)).map((n) => ({ name: originalName(n), reason: reasons[n] ?? '', tries: tries[n] ?? 0 }));
    Object.assign(status, {
      processedAt: new Date().toISOString(), pending: 0, failed: failedNow, manual: pickInboxFiles(readdirSync(dirs.manual)).length,
      needsPose: vault.entries.filter((e) => e.needsPose).length, needsLogin: outcome === 'login',
    });
    writeJson(join(root, 'tries.json'), tries);
    writeJson(join(root, 'reasons.json'), reasons);

    // Publish only when what the phone sees has changed, only from main, only the box.
    const hash = boxHash(JSON.stringify(vault) + (existsSync('private/vault/notes.json') ? readFileSync('private/vault/notes.json', 'utf8') : ''), status);
    if (hash === status.lastHash && !status.unpublished) return;
    status.unpublished = true;
    const stop = (why) => log.push(`公開しなかった: ${why}`);
    const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
    if (branch !== 'main') return stop(`main 以外 (${branch}) にいる。main に戻ると次の回に公開する`);
    const stray = run('git', ['status', '--porcelain']).stdout.split('\n').filter(Boolean).map((l) => l.slice(3)).filter((p) => !p.startsWith('docs/data/vault/') && !p.startsWith('private/'));
    if (stray.length) return stop(`箱以外の変更がある: ${stray.join(', ')}`);
    run('git', ['fetch', '-q', 'origin', 'main']);
    const ahead = run('git', ['rev-list', '--count', 'origin/main..main']).stdout.trim();
    const behind = run('git', ['rev-list', '--count', 'main..origin/main']).stdout.trim();
    if (ahead !== '0' || behind !== '0') return stop(`手元の main とネットの main がずれている (先 ${ahead} / 後 ${behind})`);
    const b = run(process.execPath, ['tools/build-vault.mjs']);
    const t = runShell('npm', ['test']);
    if (b.status !== 0 || t.status !== 0) { writeJson(join(root, 'status.json'), status); return stop(`作り直しかテストが失敗\n${b.stderr}\n${(t.stdout ?? '').slice(-1500)}`); }
    run('git', ['add', 'docs/data/vault']);
    const c = run('git', ['commit', '-q', '-m', `data: inbox ${stamp}`]);
    const p = c.status === 0 ? run('git', ['push', '-q', 'origin', 'main']) : c;
    if (p.status !== 0) return stop(`push が失敗: ${p.stderr}`);
    Object.assign(status, { unpublished: false, lastHash: hash });
    log.push('公開した');
  } finally {
    writeJson(join(root, 'status.json'), status);
    if (log.length) writeFileSync(join(dirs.logs, `${stamp}-notes.log`), log.join('\n'));
    rmSync(lock, { force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
