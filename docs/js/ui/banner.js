import { state, swipeList } from '../app.js';
import { backupDue } from '../pack.js';
import { exportBackup } from '../backup.js';

export function renderBanner(el) {
  el.replaceChildren();
  if (state.settings && backupDue({ lastBackupAt: state.lastBackupAt, swipes: swipeList() })) {
    const n = document.createElement('div');
    n.className = 'notice info';
    n.textContent = 'スワイプの記録をバックアップしよう（iCloud Drive に保存）。 ';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'linkish';
    b.textContent = '今すぐ書き出す';
    b.addEventListener('click', async () => { if (await exportBackup()) n.remove(); });
    n.append(b);
    el.append(n);
  }
  if (!state.settings && (location.hash === '' || location.hash.startsWith('#swipe'))) {
    const n = document.createElement('div');
    n.className = 'notice info';
    n.innerHTML = '自分の設定ファイルを取り込むと、似合う印と好みの割合が使えます。 ';
    const a = document.createElement('a');
    a.href = '#settings';
    a.textContent = '取り込む';
    n.append(a);
    el.append(n);
  }
}
