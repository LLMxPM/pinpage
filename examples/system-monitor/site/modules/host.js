/**
 * 文件功能：封装 PinPage L0 宿主信息与共享系统采样接口（host_info / system_stats）。
 * 说明：
 * 1. 优先读取 `capabilities.systemStats >= 1`，仅使用契约允许的只读聚合字段，不猜进程、主机名或用户名。
 * 2. 当宿主返回 `statsUnavailable`（启动初期缓存未就绪）时标记为可重试等待态，不视为故障。
 * 3. 非宿主浏览器预览环境提供平滑模拟采样，以便验证排版、图例、告警阈值和响应式切换。
 */

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

const demoState = {
  tick: 0,
  cpu: 24.5,
  memUsedRatio: 0.56,
  rx: 260 * 1024,
  tx: 48 * 1024,
  batteryPct: 84,
  charging: true,
  startedAt: Date.now() - (4 * 3600 + 28 * 60) * 1000,
};

/**
 * 获取 PinPage 原生 IPC 桥接对象。
 * 输出：具备 `invoke` 方法的宿主对象；普通浏览器返回 `null`。
 */
function getTauriBridge() {
  if (typeof window === 'undefined') return null;
  const host = window.__TAURI_INTERNALS__;
  if (!host || typeof host.invoke !== 'function') return null;
  return host;
}

/**
 * 构造标准化的结构化错误实例。
 * 输入：`code`（错误码）、`message`（中文说明）、`detail`（可选原文）。
 * 输出：附加 `code`、`detail` 与 `retryable` 属性的 Error 对象。
 */
export function createHostError(code, message, detail = '', retryable = false) {
  const err = new Error(message);
  err.code = code;
  err.detail = detail;
  err.retryable = retryable;
  return err;
}

/**
 * 将宿主返回的原始错误对象归一化为中文可读提示。
 * 输入：宿主异常对象。
 * 输出：标准化 Error 实例。
 */
export function mapHostError(error) {
  const rawCode =
    (error && typeof error === 'object' && typeof error.code === 'string' && error.code) || '';
  const detail =
    (error && typeof error === 'object' && typeof error.detail === 'string' && error.detail) ||
    (error instanceof Error ? error.message : String(error || ''));
  const normalizedCode = rawCode.replace(/^errors\./, '');

  if (normalizedCode === 'statsUnavailable') {
    return createHostError(
      'statsUnavailable',
      '宿主正在初始化首次系统采样，即将自动重试…',
      detail,
      true,
    );
  }
  return createHostError(
    normalizedCode || 'hostCallFailed',
    detail || '读取系统采样失败，将保留最近一次有效读数。',
    detail,
    true,
  );
}

/**
 * 探测 PinPage 宿主环境与 `systemStats` 契约能力。
 * 输出：`{ available, demoMode, appVersion, platform, locale, systemStatsVersion }`。
 */
export async function probeHostCapabilities() {
  const bridge = getTauriBridge();
  if (!bridge) {
    return {
      available: false,
      demoMode: true,
      appVersion: 'preview',
      platform: 'browser',
      locale: 'zh-CN',
      systemStatsVersion: 1,
    };
  }

  const info = await bridge.invoke('host_info');
  const caps = (info && typeof info.capabilities === 'object' && info.capabilities) || {};
  const systemStatsVersion = Number(caps.systemStats || 0);
  return {
    available: true,
    demoMode: false,
    appVersion: String((info && info.appVersion) || ''),
    platform: String((info && info.platform) || 'windows'),
    locale: String((info && info.locale) || 'zh-CN'),
    systemStatsVersion,
  };
}

/**
 * 规范化系统采样数据结构，确保缺失或异常数值不会污染界面计算。
 * 输入：宿主或模拟返回的原始采样对象。
 * 输出：结构完整的只读采样快照。
 */
export function normalizeStatsPayload(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const cpuRaw = data.cpu && typeof data.cpu === 'object' ? data.cpu : {};
  const memRaw = data.memory && typeof data.memory === 'object' ? data.memory : {};
  const netRaw = data.network && typeof data.network === 'object' ? data.network : {};
  const disksRaw = Array.isArray(data.disks) ? data.disks : [];

  const cpuUsage = Number(cpuRaw.usagePercent);
  const cpuCores = Number(cpuRaw.cores);
  const memTotal = Number(memRaw.totalBytes);
  const memUsed = Number(memRaw.usedBytes);
  const rx = Number(netRaw.rxBytesPerSec);
  const tx = Number(netRaw.txBytesPerSec);

  const disks = disksRaw
    .filter((item) => item && typeof item === 'object' && item.label)
    .map((item) => {
      const totalBytes = Math.max(0, Number(item.totalBytes) || 0);
      const usedBytes = Math.min(totalBytes, Math.max(0, Number(item.usedBytes) || 0));
      return {
        label: String(item.label),
        totalBytes,
        usedBytes,
      };
    });

  let battery = null;
  if (
    data.battery &&
    typeof data.battery === 'object' &&
    Number.isFinite(Number(data.battery.percent))
  ) {
    battery = {
      percent: Math.min(100, Math.max(0, Number(data.battery.percent))),
      charging: Boolean(data.battery.charging),
    };
  }

  return {
    sampledAt: Number.isFinite(Number(data.sampledAt)) ? Number(data.sampledAt) : Date.now(),
    cpu: {
      usagePercent: Number.isFinite(cpuUsage) ? Math.min(100, Math.max(0, cpuUsage)) : 0,
      cores: Number.isFinite(cpuCores) && cpuCores > 0 ? Math.round(cpuCores) : 0,
    },
    memory: {
      totalBytes: Number.isFinite(memTotal) && memTotal > 0 ? memTotal : 0,
      usedBytes: Number.isFinite(memUsed) && memUsed >= 0 ? memUsed : 0,
    },
    network: {
      rxBytesPerSec: Number.isFinite(rx) && rx >= 0 ? rx : 0,
      txBytesPerSec: Number.isFinite(tx) && tx >= 0 ? tx : 0,
    },
    disks,
    battery,
    uptimeSecs: Number.isFinite(Number(data.uptimeSecs)) ? Math.max(0, Number(data.uptimeSecs)) : 0,
  };
}

/**
 * 在普通浏览器预览中生成平滑波动的模拟系统采样数据。
 * 输出：符合 `system_stats` 契约格式的模拟快照。
 */
function buildDemoStats() {
  demoState.tick += 1;
  const t = demoState.tick;
  const wave = Math.sin(t * 0.35) * 9 + Math.cos(t * 0.13) * 5;
  const spike = t % 19 === 0 ? 18 : 0;
  demoState.cpu = Math.min(96, Math.max(6, 26 + wave + spike));
  demoState.memUsedRatio = Math.min(0.88, Math.max(0.42, 0.57 + Math.sin(t * 0.08) * 0.03));

  const rxWave = Math.max(
    14 * 1024,
    (1.4 + Math.sin(t * 0.45) * 1.1 + (t % 11 === 0 ? 3.8 : 0)) * MIB,
  );
  const txWave = Math.max(
    4 * 1024,
    (180 + Math.cos(t * 0.5) * 140 + (t % 15 === 0 ? 640 : 0)) * 1024,
  );
  demoState.rx = rxWave;
  demoState.tx = txWave;

  const totalMem = 32 * GIB;
  const usedMem = Math.round(totalMem * demoState.memUsedRatio);

  return normalizeStatsPayload({
    sampledAt: Date.now(),
    cpu: {
      usagePercent: Number(demoState.cpu.toFixed(1)),
      cores: 16,
    },
    memory: {
      totalBytes: totalMem,
      usedBytes: usedMem,
    },
    network: {
      rxBytesPerSec: Math.round(demoState.rx),
      txBytesPerSec: Math.round(demoState.tx),
    },
    disks: [
      { label: 'C:\\', totalBytes: 512 * GIB, usedBytes: 342 * GIB },
      { label: 'D:\\', totalBytes: 1024 * GIB, usedBytes: 882 * GIB },
      { label: 'E:\\', totalBytes: 2048 * GIB, usedBytes: 615 * GIB },
    ],
    battery: {
      percent: demoState.batteryPct,
      charging: demoState.charging,
    },
    uptimeSecs: Math.floor((Date.now() - demoState.startedAt) / 1000),
  });
}

/**
 * 读取最新一次系统聚合采样；浏览器预览自动切换至模拟采样。
 * 输入：`demoMode` 布尔标识。
 * 输出：归一化后的系统监控快照。
 * 约束：宿主调用失败时映射为统一结构化 Error，由上层保留已有缓存并决定重试。
 */
export async function fetchSystemStats(demoMode) {
  if (demoMode) {
    return buildDemoStats();
  }
  const bridge = getTauriBridge();
  if (!bridge) {
    return buildDemoStats();
  }
  try {
    const raw = await bridge.invoke('system_stats');
    return normalizeStatsPayload(raw);
  } catch (err) {
    throw mapHostError(err);
  }
}
