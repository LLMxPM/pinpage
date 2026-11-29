/**
 * 文件功能：封装 PinPage 宿主 L1 网络能力探测、域名逐页授权申请/撤销与受控 JSON 拉取。
 * 说明：不绕过宿主权限；普通浏览器无宿主对象时显式返回未连接宿主状态。
 */

export const WEATHER_HOST = 'wis.qq.com';

const ERROR_MESSAGES = {
  'errors.netNoGrant': '尚未授权访问腾讯天气，请先点击授权',
  'errors.netHostBlocked': '请求目标不在已授权域名范围内',
  'errors.netSsrfBlocked': '目标地址不符合公网安全访问规则',
  'errors.netInvalidRequest': '天气请求参数格式无效',
  'errors.netRedirectBlocked': '天气接口发生未授权重定向',
  'errors.netRateLimited': '请求过于频繁，请稍后再试',
  'errors.netTimeout': '天气请求超时，已保留本地缓存',
  'errors.netBodyTooLarge': '天气响应体积超出限制',
  'errors.netGrantLimit': '当前页面域名授权数量已达上限',
  'errors.netRequestFailed': '无法连接到腾讯天气服务器',
  'errors.windowNotAuthorized': '页面授权已失效，请刷新页面后重试',
};

/**
 * 获取当前窗口中的 Tauri 宿主调用对象；普通浏览器返回 null。
 */
function getInvoke() {
  const host = window.__TAURI_INTERNALS__;
  if (!host || typeof host.invoke !== 'function') return null;
  return (command, args) => host.invoke(command, args);
}

/**
 * 将宿主错误对象或消息码映射为带可读中文说明的 Error 实例。
 */
export function normalizeHostError(error) {
  if (error instanceof Error && error.hostCode) return error;
  const code = typeof error?.code === 'string' ? error.code : '';
  const detail = typeof error?.detail === 'string' ? error.detail : '';
  const message =
    ERROR_MESSAGES[code] ||
    (typeof error?.message === 'string' && error.message) ||
    detail ||
    '宿主网络调用失败';
  const wrapped = new Error(message);
  wrapped.hostCode = code;
  wrapped.detail = detail;
  return wrapped;
}

/**
 * 查询当前页面已获批的域名授权，检查是否已授权腾讯天气域名。
 */
export async function refreshNetGrants() {
  const invoke = getInvoke();
  if (!invoke) return { grants: [], hasGrant: false, grantId: null };
  try {
    const result = await invoke('net_grants');
    const grants = Array.isArray(result?.grants) ? result.grants : [];
    const matched = grants.find((item) => item?.hostPattern === WEATHER_HOST) ?? null;
    return {
      grants,
      hasGrant: Boolean(matched),
      grantId: matched?.grantId ?? null,
    };
  } catch (error) {
    throw normalizeHostError(error);
  }
}

/**
 * 探测宿主环境信息与 netFetch: 1 能力，并同步读取当前域名授权列表。
 */
export async function detectHostNet() {
  const invoke = getInvoke();
  if (!invoke) {
    return {
      inHost: false,
      supported: false,
      capabilities: {},
      grants: [],
      hasGrant: false,
      grantId: null,
    };
  }

  let info = null;
  try {
    info = await invoke('host_info');
  } catch (error) {
    throw normalizeHostError(error);
  }

  const capabilities =
    info?.capabilities && typeof info.capabilities === 'object' ? info.capabilities : {};
  const supported = Number(capabilities.netFetch) >= 1;
  if (!supported) {
    return {
      inHost: true,
      supported: false,
      capabilities,
      grants: [],
      hasGrant: false,
      grantId: null,
    };
  }

  const grantState = await refreshNetGrants();
  return {
    inHost: true,
    supported: true,
    capabilities,
    ...grantState,
  };
}

/**
 * 唤起 PinPage 原生确认框申请 wis.qq.com 域名授权；用户取消时返回 null。
 */
export async function requestWeatherGrant() {
  const invoke = getInvoke();
  if (!invoke) {
    throw new Error('当前在普通浏览器中预览，仅 PinPage 桌面端支持宿主网络授权');
  }
  try {
    const grant = await invoke('net_request_grant', { hostPattern: WEATHER_HOST });
    return grant || null;
  } catch (error) {
    throw normalizeHostError(error);
  }
}

/**
 * 撤销已授权的腾讯天气域名权限。
 */
export async function revokeWeatherGrant(grantId) {
  const invoke = getInvoke();
  if (!invoke || !grantId) return false;
  try {
    const res = await invoke('net_revoke', { grantId });
    return Boolean(res?.removed);
  } catch (error) {
    throw normalizeHostError(error);
  }
}

/**
 * 通过宿主 net_fetch 发起受控 HTTPS GET 请求并解析 UTF-8 JSON 响应。
 */
export async function hostFetchJson(url) {
  const invoke = getInvoke();
  if (!invoke) {
    throw new Error('未运行在 PinPage 宿主环境中');
  }
  let res;
  try {
    res = await invoke('net_fetch', {
      request: {
        url,
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        responseType: 'text',
      },
    });
  } catch (error) {
    throw normalizeHostError(error);
  }

  const status = Number(res?.status);
  if (!Number.isFinite(status) || status < 200 || status >= 300) {
    const err = new Error(
      `腾讯天气服务响应异常（HTTP ${Number.isFinite(status) ? status : '未知'}）`,
    );
    err.httpStatus = status;
    throw err;
  }
  if (typeof res?.bodyText !== 'string' || !res.bodyText.trim()) {
    throw new Error('腾讯天气返回内容为空');
  }
  try {
    return JSON.parse(res.bodyText);
  } catch {
    throw new Error('腾讯天气数据格式解析失败');
  }
}
