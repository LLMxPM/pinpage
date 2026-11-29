/**
 * 文件功能：管理今日专注完成记录（IndexedDB `pinpage-timer`），兼容已有统计结构并在失败时安全降级。
 */

let opening;

/**
 * 打开（或初始化）IndexedDB 记录表。
 */
function openRecords() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open('pinpage-timer', 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('sessions', {
          keyPath: 'id',
          autoIncrement: true,
        });
        store.createIndex('finishedAt', 'finishedAt');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return opening;
}

/**
 * 读取并展示今日已完成专注轮数与累计分钟数。
 */
export async function renderRecords() {
  const target = document.querySelector('#recordCount');
  if (!target) return;
  try {
    const db = await openRecords();
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const records = await new Promise((resolve, reject) => {
      const req = db
        .transaction('sessions')
        .objectStore('sessions')
        .index('finishedAt')
        .getAll(IDBKeyRange.lowerBound(start.getTime()));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const focus = records.filter((item) => item.kind === 'focus');
    target.textContent = focus.length
      ? `今日专注 ${focus.length} 轮 · ${Math.round(focus.reduce((sum, i) => sum + i.minutes, 0))} 分钟`
      : '从一轮专注开始';
  } catch {
    target.textContent = '记录暂不可用';
  }
}

/**
 * 写入一轮已完成记录（休息轮不计入专注汇总）。
 */
export async function recordSession(state, finishedAt) {
  try {
    const db = await openRecords();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('sessions', 'readwrite');
      tx.objectStore('sessions').add({
        kind: state.kind,
        minutes: state.duration / 60000,
        finishedAt,
      });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    await renderRecords();
  } catch {
    const target = document.querySelector('#recordCount');
    if (target) target.textContent = '记录保存失败';
  }
}
