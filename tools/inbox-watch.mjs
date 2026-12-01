// Watches the iPhone "send to clothes" inbox. Does nothing (and calls no AI) when it is empty.
// When files are there: moves them to private/inbox/work/<stamp>/, asks Claude Code (no window) to add them
// to private/vault/entries.json, then rebuilds the box and pushes only docs/data/vault/.
// Settings live in private/inbox/config.json: { "dirs": [...], "claude": "claude", "ffmpeg": "...", "allowedTools": "..." }
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, copyFileSync, rmSync, renameSync } from 'node:fs';
import { join, extname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const HANDLED = new Set(['.html', '.htm', '.jpg', '.jpeg', '.png', '.heic', '.mov', '.mp4', '.txt']);
const STALE_MS = 2 * 3600 * 1000;
const MAX_TRIES = 3;
const POSE_RETRY_MS = 6 * 3600 * 1000;

export const pickInboxFiles = (names) => names.filter((n) => !n.startsWith('.') && n.toLowerCase() !== 'desktop.ini' && HANDLED.has(extname(n).toLowerCase()));
export const lockIsStale = (lockMtimeMs, nowMs) => nowMs - lockMtimeMs > STALE_MS;

export function extractInstaUrl(html) {
  const m = /<meta\s+property="og:url"\s+content="([^"]+)"/i.exec(html ?? '');
  const id = m && /instagram\.com\/(?:[^/]+\/)?(reel|p)\/([A-Za-z0-9_-]+)/.exec(m[1]);
  return id ? `https://www.instagram.com/${id[1]}/${id[2]}/` : null;
}

export function runOutcome(code, output) {
  if (/Not logged in|Please run \/login/i.test(output ?? '')) return 'login';
  return code === 0 ? 'ok' : 'error';
}

const readJson = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32', ...opts });

function main() {
  const root = 'private/inbox';
  const cfg = readJson(join(root, 'config.json'), null);
  if (!cfg) { console.error('private/inbox/config.json がありません'); process.exit(1); }
  const status = readJson(join(root, 'status.json'), { processedAt: null, pending: 0, failed: [], needsPose: 0, lastPoseTry: null });
  const tries = readJson(join(root, 'tries.json'), {});

  // New files from the iPhone plus earlier failures that still have tries left.
  const incoming = cfg.dirs.flatMap((d) => (existsSync(d) ? pickInboxFiles(readdirSync(d)).map((n) => ({ dir: d, name: n })) : []));
  const retryDir = join(root, 'failed');
  const retries = existsSync(retryDir) ? pickInboxFiles(readdirSync(retryDir)).filter((n) => (tries[n] ?? 0) < MAX_TRIES).map((n) => ({ dir: retryDir, name: n })) : [];
  const entries = readJson('private/vault/entries.json', { entries: [] }).entries;
  const posesDue = entries.some((e) => e.needsPose) && (!status.lastPoseTry || Date.now() - Date.parse(status.lastPoseTry) > POSE_RETRY_MS);
  if (!incoming.length && !retries.length && !posesDue) return; // nothing to do: no AI call

  const lock = join(root, 'lock');
  if (existsSync(lock)) { if (!lockIsStale(statSync(lock).mtimeMs, Date.now())) return; rmSync(lock); }
  writeFileSync(lock, new Date().toISOString());
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const work = join(root, 'work', stamp);
  mkdirSync(work, { recursive: true });
  mkdirSync(join(root, 'logs'), { recursive: true });
  try {
    // Copy (forces iCloud to download the file), then remove the original.
    for (const f of [...incoming, ...retries]) { copyFileSync(join(f.dir, f.name), join(work, f.name)); rmSync(join(f.dir, f.name)); }
    const names = readdirSync(work);
    const prompt = `${readFileSync(join(root, 'prompt.md'), 'utf8')}\n\n今回の作業フォルダ: ${work}\n今回のファイル: ${names.join(', ') || '(なし。決めポーズ待ちの差し替えだけ)'}\n結果は ${join(work, 'result.json')} に書く。\n`;
    const r = sh(cfg.claude, ['-p', '--chrome', '--permission-mode', 'acceptEdits', '--allowedTools', `"${cfg.allowedTools}"`, '--output-format', 'text'],
      { input: prompt, cwd: process.cwd(), timeout: 60 * 60 * 1000, env: { ...process.env, FFMPEG: cfg.ffmpeg } });
    writeFileSync(join(root, 'logs', `${stamp}.log`), `exit ${r.status}\n${r.stdout ?? ''}\n${r.stderr ?? ''}`);
    const outcome = runOutcome(r.status, `${r.stdout ?? ''}${r.stderr ?? ''}`);
    const result = readJson(join(work, 'result.json'), { files: [] });
    const byName = Object.fromEntries((result.files ?? []).map((x) => [x.name, x]));

    mkdirSync(retryDir, { recursive: true });
    mkdirSync(join(root, 'done'), { recursive: true });
    const failed = [];
    for (const n of names.filter((x) => x !== 'result.json' && x !== 'poses')) {
      if (!pickInboxFiles([n]).length) continue;
      const res = byName[n];
      if (res?.ok) { renameSync(join(work, n), join(root, 'done', `${stamp}-${n}`)); delete tries[n]; continue; }
      // Not signed in is not the file's fault: keep it without using up a try.
      if (outcome !== 'login') tries[n] = (tries[n] ?? 0) + 1;
      renameSync(join(work, n), join(retryDir, n));
      failed.push({ name: n, reason: outcome === 'login' ? 'パソコンの Claude のログインが必要 (ファイルは待機中)' : res?.reason ?? (r.status === 0 ? '結果が書かれなかった' : '処理が途中で止まった'), tries: tries[n] ?? 0 });
    }
    const after = readJson('private/vault/entries.json', { entries: [] }).entries;
    Object.assign(status, { processedAt: new Date().toISOString(), pending: 0, failed, needsPose: after.filter((e) => e.needsPose).length, needsLogin: outcome === 'login' });
    if (posesDue) status.lastPoseTry = new Date().toISOString();
    writeFileSync(join(root, 'status.json'), JSON.stringify(status, null, 1));
    writeFileSync(join(root, 'tries.json'), JSON.stringify(tries, null, 1));

    const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
    if (branch !== 'main') { writeFileSync(join(root, 'logs', `${stamp}-stopped.log`), `main 以外 (${branch}) にいるので公開しなかった。main に戻れば次の回に公開する`); return; }
    // Only the box may change outside private/. Anything else stops the push.
    const changed = sh('git', ['status', '--porcelain']).stdout.split('\n').filter(Boolean).map((l) => l.slice(3));
    const stray = changed.filter((p) => !p.startsWith('docs/data/vault/') && !p.startsWith('private/'));
    if (stray.length) { writeFileSync(join(root, 'logs', `${stamp}-stopped.log`), `docs/data/vault 以外が変わったので公開しなかった:\n${stray.join('\n')}`); return; }
    const b = sh('node', ['tools/build-vault.mjs']);
    const t = sh('npm', ['test']);
    if (b.status !== 0 || t.status !== 0) { writeFileSync(join(root, 'logs', `${stamp}-stopped.log`), `作り直しかテストが失敗:\n${b.stderr}\n${t.stdout?.slice(-2000)}`); return; }
    sh('git', ['add', 'docs/data/vault']);
    const c = sh('git', ['commit', '-m', `data: inbox ${stamp}`]);
    if (c.status === 0) sh('git', ['push', 'origin', 'main']);
  } finally {
    rmSync(lock, { force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
