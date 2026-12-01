// Finds outfit changes and still moments in a video, then saves candidate frames.
// Usage: node tools/video-poses.mjs <video> <outDir>   (prints JSON: [{ from, to, picks: [{ t, file }] }])
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const W = 72, H = 128, STEP = 0.1;

// Outfit changes are isolated spikes in frame-to-frame difference; still moments are the lowest differences.
export function cutsAndStills(diffs, { duration }) {
  const vals = diffs.map((d) => d.s).sort((a, b) => a - b);
  const median = vals[Math.floor(vals.length / 2)] ?? 0;
  const thr = Math.max(110, median * 3.5);
  const cuts = [];
  diffs.forEach((d, i) => {
    const prev = diffs[i - 1]?.s ?? d.s, next = diffs[i + 1]?.s ?? d.s;
    const isolated = d.s >= 2 * ((prev + next) / 2);
    if (d.s >= thr && isolated && d.t - (cuts.at(-1) ?? 0) > 0.8) cuts.push(d.t);
  });
  const bounds = [0, ...cuts, duration];
  const segments = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const from = bounds[i], to = bounds[i + 1];
    const inside = diffs.filter((d) => d.t > from + 0.15 && d.t < to - 0.15).sort((a, b) => a.s - b.s);
    const picks = [];
    for (const d of inside) { if (picks.every((t) => Math.abs(t - d.t) >= 0.5)) picks.push(d.t); if (picks.length === 3) break; }
    segments.push({ from, to, picks: picks.sort((a, b) => a - b) });
  }
  return { cuts, segments };
}

function motion(video, ffmpeg) {
  const r = spawnSync(ffmpeg, ['-v', 'error', '-i', video, '-vf', `fps=${1 / STEP},scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
  const size = W * H * 3, n = Math.floor(r.stdout.length / size), diffs = [];
  for (let f = 1; f < n; f++) {
    let s = 0;
    for (let i = 0; i < size; i++) s += Math.abs(r.stdout[f * size + i] - r.stdout[(f - 1) * size + i]);
    diffs.push({ t: +(f * STEP).toFixed(2), s: s / (W * H) });
  }
  return { diffs, duration: n * STEP };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [video, outDir] = process.argv.slice(2);
  const ffmpeg = process.env.FFMPEG || 'ffmpeg';
  mkdirSync(outDir, { recursive: true });
  const { diffs, duration } = motion(video, ffmpeg);
  const { segments } = cutsAndStills(diffs, { duration });
  const out = segments.map((s, i) => ({ from: s.from, to: s.to, picks: s.picks.map((t, j) => {
    const file = join(outDir, `look${i + 1}-${'ABC'[j]}-${t}s.jpg`);
    spawnSync(ffmpeg, ['-v', 'error', '-y', '-ss', String(t), '-i', video, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '3', file]);
    return { t, file };
  }) }));
  console.log(JSON.stringify(out, null, 1));
}
