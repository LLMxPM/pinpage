/**
 * 文件功能：提供系统监控指标格式化、阈值分级、磁盘过滤与滑动历史采样缓冲区等纯逻辑计算。
 * 说明：不依赖 DOM 与浏览器全局变量，可在 Node 环境直接运行单元测试。
 */

const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;
const TB = GB * 1024;

export const HIGH_WARN_THRESHOLD = 85;
export const CRITICAL_THRESHOLD = 92;

/**
 * 将字节数格式化为易读的容量文本。
 * 输入：非负字节数 `bytes`。
 * 输出：容量字符串（如 `"18.4 GB"`、`"512 MB"`）。
 */
export function formatBytes(bytes) {
  const val = Number(bytes);
  if (!Number.isFinite(val) || val < 0) return '--';
  if (val >= TB) return `${(val / TB).toFixed(2)} TB`;
  if (val >= GB) return `${(val / GB).toFixed(1)} GB`;
  if (val >= MB) return `${(val / MB).toFixed(0)} MB`;
  if (val >= KB) return `${(val / KB).toFixed(0)} KB`;
  return `${Math.round(val)} B`;
}

/**
 * 将已用与总量字节格式化为紧凑比值（同量级自动省略重复单位，防止窄卡片截断）。
 * 输入：`usedBytes`、`totalBytes`。
 * 输出：如 `"16.5/28.8 GB"` 或 `"820 MB/16.0 GB"`。
 */
export function formatCompactBytePair(usedBytes, totalBytes) {
  const used = Number(usedBytes);
  const total = Number(totalBytes);
  if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0) return '-- / --';

  const units = [
    { limit: TB, suffix: 'TB', digits: 2 },
    { limit: GB, suffix: 'GB', digits: 1 },
    { limit: MB, suffix: 'MB', digits: 0 },
    { limit: KB, suffix: 'KB', digits: 0 },
  ];
  const pickUnit = (v) => units.find((u) => v >= u.limit) || { limit: 1, suffix: 'B', digits: 0 };
  const uUsed = pickUnit(used);
  const uTotal = pickUnit(total);
  if (uUsed.suffix === uTotal.suffix) {
    return `${(used / uTotal.limit).toFixed(uTotal.digits)}/${(total / uTotal.limit).toFixed(uTotal.digits)} ${uTotal.suffix}`;
  }
  return `${formatBytes(used)}/${formatBytes(total)}`;
}

/**
 * 将每秒字节吞吐格式化为字节速率或比特速率。
 * 输入：`bytesPerSec`（字节/秒）、`unit`（`'bytes'` | `'bits'`）。
 * 输出：速率文本（如 `"2.45 MB/s"` 或 `"19.6 Mbps"`）。
 */
export function formatNetRate(bytesPerSec, unit = 'bytes') {
  const val = Number(bytesPerSec);
  if (!Number.isFinite(val) || val < 0) return '--';

  if (unit === 'bits') {
    const bits = val * 8;
    if (bits >= 1e9) return `${(bits / 1e9).toFixed(2)} Gbps`;
    if (bits >= 1e6) return `${(bits / 1e6).toFixed(1)} Mbps`;
    if (bits >= 1e3) return `${(bits / 1e3).toFixed(0)} Kbps`;
    return `${Math.round(bits)} bps`;
  }

  if (val >= GB) return `${(val / GB).toFixed(2)} GB/s`;
  if (val >= MB) return `${(val / MB).toFixed(2)} MB/s`;
  if (val >= KB) return `${(val / KB).toFixed(val >= 100 * KB ? 0 : 1)} KB/s`;
  return `${Math.round(val)} B/s`;
}

/**
 * 格式化百分比数值。
 * 输入：原始百分比 `value`、精度 `digits`（默认 1 位小数）。
 * 输出：带 `%` 的文本（如 `"24.5%"`）。
 */
export function formatPercent(value, digits = 1) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '--%';
  const clamped = Math.min(100, Math.max(0, num));
  if (clamped >= 99.95 || digits === 0) return `${Math.round(clamped)}%`;
  return `${clamped.toFixed(digits)}%`;
}

/**
 * 将系统运行时长（秒）格式化为紧凑中文时长标签。
 * 输入：`uptimeSecs`。
 * 输出：紧凑时长文本（如 `"2天 4h"`、`"4h 28m"`、`"12m"`）。
 */
export function formatUptime(uptimeSecs) {
  const total = Math.floor(Number(uptimeSecs));
  if (!Number.isFinite(total) || total < 0) return '--';
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}天 ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${total}s`;
}

/**
 * 映射平台内部标识为易读名称。
 * 输入：`platform`、是否处于演示模式 `demoMode`。
 * 输出：平台标签。
 */
export function formatPlatformLabel(platform, demoMode = false) {
  if (demoMode) return '浏览器演示';
  const map = {
    windows: 'Windows',
    macos: 'macOS',
    linux: 'Linux',
  };
  return map[String(platform || '').toLowerCase()] || '桌面宿主';
}

/**
 * 计算采样数据新鲜度文案。
 * 输入：`sampledAt`（Unix 毫秒）、`nowMs`（当前时间）、`paused`（是否暂停）。
 * 输出：简短状态文本。
 */
export function formatSampleAge(sampledAt, nowMs = Date.now(), paused = false) {
  if (paused) return '已暂停';
  const ts = Number(sampledAt);
  if (!Number.isFinite(ts) || ts <= 0) return '等待采样';
  const diffSecs = Math.max(0, Math.round((nowMs - ts) / 1000));
  if (diffSecs <= 2) return '实时 · 刚刚';
  if (diffSecs < 60) return `${diffSecs} 秒前`;
  return `${Math.floor(diffSecs / 60)} 分钟前`;
}

/**
 * 格式化时间点为 HH:MM:SS。
 * 输入：Unix 毫秒时间戳 `ts`。
 * 输出：`HH:MM:SS` 字符串。
 */
export function formatClockTime(ts) {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return '--:--:--';
  const d = new Date(num);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * 根据占用率与告警高亮开关计算状态等级。
 * 输入：`percent`、`highlightEnabled`。
 * 输出：`'normal' | 'warn' | 'danger'`。
 */
export function classifyLoadLevel(percent, highlightEnabled = true) {
  if (!highlightEnabled) return 'normal';
  const num = Number(percent);
  if (!Number.isFinite(num)) return 'normal';
  if (num >= CRITICAL_THRESHOLD) return 'danger';
  if (num >= HIGH_WARN_THRESHOLD) return 'warn';
  return 'normal';
}

/**
 * 计算内存或磁盘占用百分比。
 * 输入：`usedBytes`、`totalBytes`。
 * 输出：`0~100` 数值。
 */
export function calcRatioPercent(usedBytes, totalBytes) {
  const total = Number(totalBytes);
  const used = Number(usedBytes);
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(used) || used < 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, (used / total) * 100));
}

/**
 * 根据用户隐藏盘符配置过滤可见磁盘卷列表。
 * 输入：`disks`（全部磁盘数组）、`hiddenLabels`（隐藏盘符列表）。
 * 输出：可见磁盘数组。
 */
export function filterVisibleDisks(disks, hiddenLabels) {
  const list = Array.isArray(disks) ? disks : [];
  const hiddenSet = new Set(Array.isArray(hiddenLabels) ? hiddenLabels : []);
  return list.filter((disk) => disk && !hiddenSet.has(disk.label));
}

/**
 * 创建带时间窗口裁剪与峰值跟踪的历史采样缓冲区。
 * 输入：最大保留点数 `maxPoints`（默认 240，覆盖 120s@1s 余量）。
 * 输出：具备 `push`、`getWindow`、`getSummary`、`reset` 方法的跟踪器对象。
 */
export function createHistoryTracker(maxPoints = 240) {
  let samples = [];

  return {
    /**
     * 写入一条实时系统采样。
     */
    push(snapshot) {
      if (!snapshot) return;
      const memPct = calcRatioPercent(snapshot.memory.usedBytes, snapshot.memory.totalBytes);
      const item = {
        ts: Number(snapshot.sampledAt) || Date.now(),
        cpu: snapshot.cpu.usagePercent,
        mem: memPct,
        rx: snapshot.network.rxBytesPerSec,
        tx: snapshot.network.txBytesPerSec,
      };
      samples.push(item);
      if (samples.length > maxPoints) {
        samples = samples.slice(samples.length - maxPoints);
      }
    },

    /**
     * 读取最近 `windowSecs` 秒内的样本列表（若时间跨度不足则保底返回最后样本）。
     */
    getWindow(windowSecs = 60, referenceNow = Date.now()) {
      if (samples.length === 0) return [];
      const latestTs = Math.max(referenceNow, samples[samples.length - 1].ts);
      const cutoff = latestTs - Math.max(10, Number(windowSecs) || 60) * 1000;
      const sliced = samples.filter((s) => s.ts >= cutoff);
      return sliced.length > 0 ? sliced : samples.slice(-1);
    },

    /**
     * 汇总当前窗口内均值及峰值（与趋势图共享统一口径，避免左/右栏读数不一致）。
     */
    getSummary(windowSecs = 60, referenceNow = Date.now()) {
      const list = this.getWindow(windowSecs, referenceNow);
      if (list.length === 0) {
        return {
          count: 0,
          avgCpu: 0,
          avgMem: 0,
          windowPeakCpu: 0,
          windowPeakMem: 0,
          windowPeakRx: 0,
          windowPeakTx: 0,
        };
      }
      let sumCpu = 0;
      let sumMem = 0;
      let wCpu = 0;
      let wMem = 0;
      let wRx = 0;
      let wTx = 0;
      for (const item of list) {
        sumCpu += item.cpu;
        sumMem += item.mem;
        if (item.cpu > wCpu) wCpu = item.cpu;
        if (item.mem > wMem) wMem = item.mem;
        if (item.rx > wRx) wRx = item.rx;
        if (item.tx > wTx) wTx = item.tx;
      }
      return {
        count: list.length,
        avgCpu: sumCpu / list.length,
        avgMem: sumMem / list.length,
        windowPeakCpu: wCpu,
        windowPeakMem: wMem,
        windowPeakRx: wRx,
        windowPeakTx: wTx,
      };
    },

    /**
     * 清空缓存曲线（保留最近 1 条采样避免界面闪烁为空）。
     */
    reset() {
      const last = samples.length > 0 ? samples[samples.length - 1] : null;
      samples = last ? [last] : [];
    },
  };
}
