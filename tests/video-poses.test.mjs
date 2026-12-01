import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutsAndStills } from '../tools/video-poses.mjs';

// Motion per 0.2 s measured on a 6-outfit reel (2026-12-01): outfit changes at 2.6, 5.4, 7.8, 10.2, 12.6 s.
const RAW = [[0.2,21],[0.4,20],[0.6,52],[0.8,23],[1,26],[1.2,28],[1.4,40],[1.6,56],[1.8,57],[2,51],[2.2,54],[2.4,71],[2.6,172],[2.8,20],[3,22],[3.2,19],[3.4,32],[3.6,23],[3.8,26],[4,30],[4.2,33],[4.4,115],[4.6,86],[4.8,130],[5,88],[5.2,114],[5.4,160],[5.6,14],[5.8,24],[6,21],[6.2,23],[6.4,55],[6.6,46],[6.8,48],[7,53],[7.2,63],[7.4,57],[7.6,72],[7.8,147],[8,10],[8.2,11],[8.4,36],[8.6,25],[8.8,25],[9,28],[9.2,52],[9.4,49],[9.6,64],[9.8,74],[10,0],[10.2,163],[10.4,11],[10.6,18],[10.8,12],[11,12],[11.2,14],[11.4,21],[11.6,47],[11.8,33],[12,35],[12.2,48],[12.4,62],[12.6,185],[12.8,14],[13,12],[13.2,73],[13.4,31],[13.6,35],[13.8,46],[14,88],[14.2,84]];
const diffs = RAW.map(([t, s]) => ({ t, s }));

test('finds the outfit changes as isolated spikes', () => {
  const { cuts } = cutsAndStills(diffs, { duration: 14.4 });
  assert.deepEqual(cuts, [2.6, 5.4, 7.8, 10.2, 12.6]);
});

test('picks up to three still moments per outfit, apart from each other and from the cut', () => {
  const { segments } = cutsAndStills(diffs, { duration: 14.4 });
  assert.equal(segments.length, 6);
  for (const s of segments) {
    assert.ok(s.picks.length >= 1 && s.picks.length <= 3);
    for (const t of s.picks) assert.ok(t > s.from + 0.1 && t < s.to - 0.1, `${t} in ${s.from}-${s.to}`);
    for (let i = 1; i < s.picks.length; i++) assert.ok(s.picks[i] - s.picks[i - 1] >= 0.5);
  }
  assert.ok(segments[1].picks.includes(3.2));
  assert.ok(segments[3].picks.includes(8));
});

test('a video with no spikes is one outfit', () => {
  const flat = Array.from({ length: 30 }, (_, i) => ({ t: (i + 1) * 0.2, s: 20 + (i % 3) }));
  const r = cutsAndStills(flat, { duration: 6.2 });
  assert.deepEqual(r.cuts, []);
  assert.equal(r.segments.length, 1);
});
