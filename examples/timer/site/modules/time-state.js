/**
 * 文件功能：校验并恢复专注倒计时与秒表状态，基于真实时间戳计算剩余或流逝时间。
 */

export const MAX_DURATION = 86400000;

/**
 * 恢复倒计时状态，过滤越界字段并保留 focus/rest 类型。
 */
export function restoreTimer(raw) {
  const fallback = { duration: 1500000, remaining: 1500000, deadline: null, kind: 'focus' };
  if (
    !raw ||
    !Number.isFinite(raw.duration) ||
    raw.duration <= 0 ||
    raw.duration > MAX_DURATION ||
    !Number.isFinite(raw.remaining) ||
    raw.remaining < 0 ||
    raw.remaining > raw.duration ||
    (raw.deadline !== null &&
      (!Number.isFinite(raw.deadline) || raw.deadline < 0 || raw.deadline > 8640000000000000))
  ) {
    return fallback;
  }
  return {
    duration: raw.duration,
    remaining: raw.remaining,
    deadline: raw.deadline,
    kind: raw.kind === 'rest' ? 'rest' : 'focus',
  };
}

/**
 * 按当前时刻计算倒计时剩余毫秒数（不依赖定时器次数累加）。
 */
export function remainingAt(state, now) {
  return state.deadline === null ? state.remaining : Math.max(0, state.deadline - now);
}

/**
 * 结算倒计时到期状态，仅在到期瞬间返回一次 true 以便落盘与记次。
 */
export function settleTimer(state, now) {
  if (state.deadline === null || remainingAt(state, now) > 0) return false;
  state.deadline = null;
  state.remaining = 0;
  return true;
}

/**
 * 恢复秒表运行态，过滤异常起始时间戳。
 */
export function restoreStopwatch(raw) {
  return {
    elapsed:
      Number.isFinite(raw?.elapsed) && raw.elapsed >= 0 && raw.elapsed <= 31536000000
        ? raw.elapsed
        : 0,
    startedAt:
      Number.isFinite(raw?.startedAt) && raw.startedAt >= 0 && raw.startedAt <= Date.now()
        ? raw.startedAt
        : null,
  };
}

/**
 * 计算秒表当前流逝毫秒数（防系统时间回拨出现负数）。
 */
export function elapsedAt(state, now) {
  return state.elapsed + (state.startedAt === null ? 0 : Math.max(0, now - state.startedAt));
}

/**
 * 将毫秒格式化为 MM:SS 或 H:MM:SS。
 */
export function formatDuration(milliseconds) {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const seconds = String(total % 60).padStart(2, '0');
  const minutes = String(Math.floor(total / 60) % 60).padStart(2, '0');
  return total >= 3600
    ? `${Math.floor(total / 3600)}:${minutes}:${seconds}`
    : `${minutes}:${seconds}`;
}
