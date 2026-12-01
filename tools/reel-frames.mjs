// Takes still moments out of an Instagram reel from its address alone.
// Fixed code drives a throwaway, signed-out, windowless Edge (fresh empty profile, deleted afterwards).
// No AI touches the browser and no page text is passed on: only video frames come out.
// Usage: node tools/reel-frames.mjs <url> <outDir> <prefix>
//   writes <prefix>.f01.jpg … and <prefix>.sheet.jpg (numbered contact sheet), prints JSON { dur, sheet, frames: [{ file, t }] }
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const EVERY = 0.5, MAX_FRAMES = 48;

export const reelUrlOk = (url) => typeof url === 'string' && /^https:\/\/www\.instagram\.com\/(reel|p)\/[A-Za-z0-9_-]+\/$/.test(url);

// One moment per half second (at most 48): the calmest measured moment in each window, else the window's middle.
export function stillTimes(diffs, dur) {
  const n = Math.min(MAX_FRAMES, Math.max(1, Math.round(dur / EVERY))), step = dur / n, times = [];
  for (let k = 0; k < n; k++) {
    const a = k * step, b = a + step;
    const best = diffs.filter((d) => d.t >= a + 0.05 && d.t < b).sort((p, q) => p.s - q.s)[0];
    times.push(best ? best.t : +(a + step / 2).toFixed(2));
  }
  return times;
}

export const sheetCols = (n) => (n <= 12 ? 4 : n <= 30 ? 6 : 8);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let current = null; // the running browser, so the time limit can close it too

async function grab(url, outDir, prefix, edge) {
  const prof = mkdtempSync(join(tmpdir(), 'reel-frames-'));
  const browser = spawn(edge, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=500,900', 'about:blank'], { stdio: 'ignore' });
  current = { browser, prof };
  let ws;
  try {
    let port;
    for (let i = 0; i < 50 && !port; i++) { await sleep(200); const f = join(prof, 'DevToolsActivePort'); if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0].trim(); }
    if (!port) throw new Error('ブラウザが起動しない');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
    let id = 0; const wait = new Map();
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(`ページ内で失敗: ${r.result.exceptionDetails.text ?? ''}`);
      return r.result?.result?.value;
    };
    await send('Page.navigate', { url });
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) { await sleep(500); ok = await ev(`(() => { const v = document.querySelector('video'); return !!(v && v.readyState >= 2 && isFinite(v.duration) && v.duration > 0); })()`); }
    if (!ok) throw new Error('動画が再生できない (ログインを求められた可能性)');

    // Play once to buffer the whole clip, then measure motion between moments.
    const m = await ev(`(async () => {
      const v = document.querySelector('video'); v.muted = true; v.currentTime = 0; v.playbackRate = 2; await v.play().catch(() => {});
      const dur = v.duration;
      await new Promise((r) => { const tick = () => (v.ended || v.currentTime >= dur - 0.05) ? r() : setTimeout(tick, 200); tick(); setTimeout(r, (dur / 2 + 15) * 1000); });
      v.pause();
      window.__seek = (t) => new Promise((r) => { const d = () => { v.removeEventListener('seeked', d); r(); }; v.addEventListener('seeked', d); v.currentTime = t; setTimeout(d, 3000); });
      const W = 72, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true });
      const step = Math.max(0.1, dur / 600), diffs = []; let prev = null;
      for (let f = 0; f * step < dur - 0.05; f++) {
        await window.__seek(f * step); x.drawImage(v, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data;
        if (prev) { let s = 0; for (let i = 0; i < d.length; i += 4) s += Math.abs(d[i] - prev[i]) + Math.abs(d[i + 1] - prev[i + 1]) + Math.abs(d[i + 2] - prev[i + 2]); diffs.push({ t: +(f * step).toFixed(2), s: s / (W * H) }); }
        prev = d;
      }
      return { dur, diffs, vw: v.videoWidth, vh: v.videoHeight };
    })()`);
    if (!m?.vw) throw new Error('映像の大きさが分からない');

    const times = stillTimes(m.diffs, m.dur), cols = sheetCols(times.length), tw = 180, th = Math.round(tw * m.vh / m.vw), rows = Math.ceil(times.length / cols);
    await ev(`(() => { const s = document.createElement('canvas'); s.width = ${cols * tw}; s.height = ${rows * th}; const x = s.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, s.width, s.height); window.__sheet = s;
      const f = document.createElement('canvas'); f.width = 720; f.height = ${Math.round(720 * m.vh / m.vw)}; window.__full = f; return true; })()`);
    const frames = [];
    // One frame per call: one big reply with every picture stalls the connection.
    for (const [i, t] of times.entries()) {
      const label = String(i + 1).padStart(2, '0'), px = (i % cols) * tw, py = Math.floor(i / cols) * th;
      const b64 = await ev(`(async () => { const v = document.querySelector('video'); await window.__seek(${t});
        const f = window.__full; f.getContext('2d').drawImage(v, 0, 0, f.width, f.height);
        const sx = window.__sheet.getContext('2d'); sx.drawImage(v, ${px}, ${py}, ${tw}, ${th}); sx.strokeStyle = '#000'; sx.strokeRect(${px}, ${py}, ${tw}, ${th});
        sx.fillStyle = '#ff0'; sx.fillRect(${px}, ${py}, 34, 26); sx.fillStyle = '#000'; sx.font = 'bold 20px sans-serif'; sx.fillText('${label}', ${px + 4}, ${py + 20});
        return f.toDataURL('image/jpeg', 0.85).split(',')[1]; })()`);
      if (!b64) throw new Error('コマを保存できない');
      const file = `${prefix}.f${label}.jpg`;
      writeFileSync(join(outDir, file), Buffer.from(b64, 'base64'));
      frames.push({ file, t });
    }
    const sheet = `${prefix}.sheet.jpg`;
    writeFileSync(join(outDir, sheet), Buffer.from(await ev(`window.__sheet.toDataURL('image/jpeg', 0.8).split(',')[1]`), 'base64'));
    return { dur: +m.dur.toFixed(2), sheet, frames };
  } finally {
    try { ws?.close(); } catch {}
    browser.kill();
    await sleep(1000);
    try { rmSync(prof, { recursive: true, force: true }); } catch {}
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [url, outDir, prefix] = process.argv.slice(2);
  if (!reelUrlOk(url) || !outDir || !prefix) { console.error('使い方: node tools/reel-frames.mjs https://www.instagram.com/reel/<id>/ <outDir> <prefix>'); process.exit(2); }
  const edge = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  mkdirSync(outDir, { recursive: true });
  const deadline = setTimeout(() => { console.error('時間切れ'); current?.browser.kill(); setTimeout(() => { try { rmSync(current.prof, { recursive: true, force: true }); } catch {} process.exit(3); }, 1000); }, 5 * 60 * 1000);
  try { console.log(JSON.stringify(await grab(url, outDir, prefix, edge))); clearTimeout(deadline); process.exit(0); }
  catch (e) { console.error(e.message); process.exit(1); }
}
