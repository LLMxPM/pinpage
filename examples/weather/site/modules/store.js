/**
 * 文件功能：校验并持久化天气工具的城市列表、主题偏好、显示模式及按城市分桶的天气快照缓存。
 */

import { buildCityRecord } from '../data/cn-cities.js';

const STORAGE_KEY = 'pinpage-weather-v1';
const MAX_CITIES = 8;

export const THEME_ORDER = ['glass-light', 'glass-dark', 'paper-warm'];

/**
 * 生成默认初始城市列表（北京兜底，首次打开会自动尝试 IP 定位替换/置顶）。
 */
export function defaultCity() {
  return buildCityRecord('北京', '北京', '', false);
}

/**
 * 返回独立拷贝的默认页面状态。
 */
export function defaults() {
  const initCity = defaultCity();
  return {
    cities: [initCity],
    selectedCityId: initCity.id,
    ipLocatedOnce: false,
    theme: 'glass-light',
    ambientGlow: true,
    hideHeader: false,
    intervalMin: 30,
    activeTab: 'hourly',
    cache: {},
  };
}

/**
 * 校验单个城市记录结构。
 */
function sanitizeCity(item) {
  if (!item || typeof item !== 'object') return null;
  const rec = buildCityRecord(item.province, item.city, item.county, Boolean(item.isLocated));
  if (!rec) return null;
  if (rec.province.length > 24 || rec.city.length > 24 || rec.county.length > 24) return null;
  return rec;
}

/**
 * 校验缓存的天气快照对象，防止过期损坏或非法类型污染渲染。
 */
function sanitizeWeatherCache(snapshot, expectedCityId) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  if (snapshot.cityId !== expectedCityId) return null;
  if (!Number.isFinite(snapshot.fetchedAt) || snapshot.fetchedAt <= 0) return null;
  if (!snapshot.observe || !Number.isFinite(snapshot.observe.degree)) return null;
  if (!Array.isArray(snapshot.hourly) || !Array.isArray(snapshot.daily)) return null;
  return {
    cityId: snapshot.cityId,
    locationLabel: String(snapshot.locationLabel || '').slice(0, 40),
    fetchedAt: snapshot.fetchedAt,
    updateClock: String(snapshot.updateClock || '').slice(0, 10),
    observe: {
      degree: snapshot.observe.degree,
      weather: String(snapshot.observe.weather || '').slice(0, 20),
      weatherFull: String(snapshot.observe.weatherFull || '').slice(0, 24),
      weatherCode: String(snapshot.observe.weatherCode || '').slice(0, 6),
      humidity: Number.isFinite(snapshot.observe.humidity) ? snapshot.observe.humidity : null,
      pressure: Number.isFinite(snapshot.observe.pressure) ? snapshot.observe.pressure : null,
      precipitation: String(snapshot.observe.precipitation || '0').slice(0, 12),
      windDirection: String(snapshot.observe.windDirection || '').slice(0, 12),
      windPower: String(snapshot.observe.windPower || '').slice(0, 12),
    },
    todayMin: Number.isFinite(snapshot.todayMin) ? snapshot.todayMin : null,
    todayMax: Number.isFinite(snapshot.todayMax) ? snapshot.todayMax : null,
    air: snapshot.air && Number.isFinite(snapshot.air.aqi) ? snapshot.air : null,
    rise:
      snapshot.rise && typeof snapshot.rise === 'object'
        ? {
            sunrise: String(snapshot.rise.sunrise || '').slice(0, 5),
            sunset: String(snapshot.rise.sunset || '').slice(0, 5),
          }
        : { sunrise: '', sunset: '' },
    alarms: Array.isArray(snapshot.alarms) ? snapshot.alarms.slice(0, 3) : [],
    hourly: snapshot.hourly.slice(0, 24),
    daily: snapshot.daily.slice(0, 7),
    indices: Array.isArray(snapshot.indices) ? snapshot.indices.slice(0, 4) : [],
  };
}

/**
 * 从 localStorage 读取并校验页面状态；存储损坏或超限时回退默认值。
 */
export function loadState() {
  try {
    const rawText = localStorage.getItem(STORAGE_KEY);
    if (!rawText) return { state: defaults(), available: true };
    if (rawText.length > 512 * 1024) throw new Error('存储体积超限');
    const raw = JSON.parse(rawText);
    const state = defaults();

    if (Array.isArray(raw?.cities)) {
      const unique = new Map();
      for (const item of raw.cities) {
        const clean = sanitizeCity(item);
        if (clean && !unique.has(clean.id)) {
          unique.set(clean.id, clean);
        }
        if (unique.size >= MAX_CITIES) break;
      }
      if (unique.size > 0) {
        state.cities = [...unique.values()];
      }
    }

    state.selectedCityId = state.cities.some((c) => c.id === raw?.selectedCityId)
      ? raw.selectedCityId
      : state.cities[0].id;

    if (typeof raw?.ipLocatedOnce === 'boolean') state.ipLocatedOnce = raw.ipLocatedOnce;
    if (THEME_ORDER.includes(raw?.theme)) state.theme = raw.theme;
    if (typeof raw?.ambientGlow === 'boolean') state.ambientGlow = raw.ambientGlow;
    if (typeof raw?.hideHeader === 'boolean') state.hideHeader = raw.hideHeader;
    if ([0, 15, 30, 60].includes(raw?.intervalMin)) state.intervalMin = raw.intervalMin;
    if (['hourly', 'daily', 'indices'].includes(raw?.activeTab)) state.activeTab = raw.activeTab;

    if (raw?.cache && typeof raw.cache === 'object') {
      const nextCache = {};
      for (const city of state.cities) {
        const cleaned = sanitizeWeatherCache(raw.cache[city.id], city.id);
        if (cleaned) nextCache[city.id] = cleaned;
      }
      state.cache = nextCache;
    }

    return { state, available: true };
  } catch {
    return { state: defaults(), available: false };
  }
}

/**
 * 将天气状态与缓存写入 localStorage，只保存当前关注城市对应缓存以控制体积。
 */
export function saveState(state) {
  try {
    const validIds = new Set(state.cities.map((c) => c.id));
    const prunedCache = {};
    for (const id of validIds) {
      if (state.cache?.[id]) prunedCache[id] = state.cache[id];
    }
    const payload = {
      cities: state.cities.slice(0, MAX_CITIES),
      selectedCityId: state.selectedCityId,
      ipLocatedOnce: Boolean(state.ipLocatedOnce),
      theme: state.theme,
      ambientGlow: Boolean(state.ambientGlow),
      hideHeader: Boolean(state.hideHeader),
      intervalMin: state.intervalMin,
      activeTab: state.activeTab,
      cache: prunedCache,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * 将城市添加或置顶到已保存列表（最多保留 8 个），并设为当前选中。
 */
export function upsertCity(state, cityRecord, pinFirst = false) {
  if (!cityRecord?.id) return state.selectedCityId;
  const others = state.cities.filter((c) => c.id !== cityRecord.id);
  state.cities = pinFirst
    ? [cityRecord, ...others].slice(0, MAX_CITIES)
    : [...others, cityRecord].slice(-MAX_CITIES);
  state.selectedCityId = cityRecord.id;
  return cityRecord.id;
}
