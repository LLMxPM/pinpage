/**
 * 文件功能：负责腾讯天气实时/逐小时/七日/空气/预警/指数数据拉取与清洗，以及城市搜索和首次 IP 定位。
 */

import { buildCityRecord, CN_CITIES, matchCityByGeo } from '../data/cn-cities.js';
import { hostFetchJson } from './host-net.js';
import { isNightByRise } from './weather-codes.js';

export const DATA_SOURCE = '腾讯天气';

const WEATHER_API = 'https://wis.qq.com/weather/common';
const CITY_SEARCH_API = 'https://wis.qq.com/city/like';

/**
 * 将时间戳按东八区（北京时间）拆解为日期与紧凑时间戳。
 */
export function beijingDateParts(now = Date.now()) {
  const bj = new Date(now + 8 * 3600000);
  const yyyy = String(bj.getUTCFullYear());
  const mm = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(bj.getUTCDate()).padStart(2, '0');
  const hh = String(bj.getUTCHours()).padStart(2, '0');
  const mi = String(bj.getUTCMinutes()).padStart(2, '0');
  return {
    dateDash: `${yyyy}-${mm}-${dd}`,
    dateCompact: `${yyyy}${mm}${dd}`,
    ymdhCompact: `${yyyy}${mm}${dd}${hh}`,
    hm: `${hh}:${mi}`,
  };
}

/**
 * 解析有限数字；非法或缺失字符串返回 null。
 */
function parseFinite(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value.trim())) return null;
  const num = Number(value.trim());
  return Number.isFinite(num) ? num : null;
}

/**
 * 将腾讯紧凑时间串（YYYYMMDDHHmm 或 YYYYMMDDHHmmss）格式化为 HH:mm。
 */
function formatUpdateClock(raw) {
  const digits = String(raw || '').trim();
  if (/^\d{12,14}$/.test(digits)) {
    return `${digits.slice(8, 10)}:${digits.slice(10, 12)}`;
  }
  return '';
}

/**
 * 使用支持浏览器 CORS 的公开 IP 接口定位当前网络所在城市，并转换为内置中文省市。
 */
export async function locateCityByIp() {
  const candidates = [
    async () => {
      const resp = await fetch('https://ipwho.is/', {
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(6000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (data?.success === false) throw new Error(data?.message || '定位失败');
      return {
        city: data?.city,
        region: data?.region,
        latitude: data?.latitude,
        longitude: data?.longitude,
      };
    },
    async () => {
      const resp = await fetch('https://get.geojs.io/v1/ip/geo.json', {
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(6000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      return {
        city: data?.city,
        region: data?.region,
        latitude: data?.latitude,
        longitude: data?.longitude,
      };
    },
  ];

  let lastError = null;
  for (const probe of candidates) {
    try {
      const geo = await probe();
      return matchCityByGeo(geo);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('IP 定位不可用');
}

/**
 * 解析腾讯 city/like 返回的区县与城市字典，去重并限制最多返回 10 项。
 */
export function parseTencentCityList(payload) {
  if (
    !payload ||
    Number(payload.status) !== 200 ||
    !payload.data ||
    typeof payload.data !== 'object'
  ) {
    return [];
  }
  const seen = new Set();
  const list = [];
  for (const rawLabel of Object.values(payload.data)) {
    if (typeof rawLabel !== 'string') continue;
    const parts = rawLabel
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length < 2) continue;
    const province = parts[0];
    const city = parts[1];
    const county = parts[2] || '';
    const record = buildCityRecord(province, city, county);
    if (!record || seen.has(record.id)) continue;
    seen.add(record.id);
    list.push(record);
    if (list.length >= 10) break;
  }
  return list;
}

/**
 * 解析并清洗腾讯天气全量响应（实况、48h 逐小时、今日起 7 日预报、国标 AQI、预警、日出日落与生活指数）。
 */
export function parseTencentWeather(payload, location, now = Date.now()) {
  if (!payload || Number(payload.status) !== 200 || !payload.data?.observe) {
    throw new Error('未获取到有效天气数据');
  }
  const data = payload.data;
  const obs = data.observe;
  const degree = parseFinite(obs.degree);
  if (degree === null || degree < -90 || degree > 70) {
    throw new Error('实况温度数据异常');
  }

  const bj = beijingDateParts(now);

  // 1. 优先解析今日日出日落，用于准确判断当前及各整点预报的昼夜状态
  const rawRise = data.rise && typeof data.rise === 'object' ? Object.values(data.rise) : [];
  const matchedRise = rawRise.find((item) => item?.time === bj.dateCompact) || rawRise[0] || null;
  const rise = matchedRise
    ? {
        sunrise: String(matchedRise.sunrise || '').slice(0, 5),
        sunset: String(matchedRise.sunset || '').slice(0, 5),
      }
    : { sunrise: '', sunset: '' };

  const parseRiseMin = (hm, fallback) => {
    const m = /^(\d{2}):(\d{2})$/.exec(String(hm || '').trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
  };
  const sunriseMin = parseRiseMin(rise.sunrise, 360);
  const sunsetMin = parseRiseMin(rise.sunset, 1080);

  // 2. 解析未来逐小时预报（最多保留 24 条，并把当前整点对齐实况温度与昼夜图标）
  const rawHourly =
    data.forecast_1h && typeof data.forecast_1h === 'object'
      ? Object.entries(data.forecast_1h)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([, v]) => v)
      : [];
  const hourly = [];
  for (const item of rawHourly) {
    const temp = parseFinite(item?.degree);
    const stamp = String(item?.update_time || '');
    if (temp === null || !/^\d{12,14}$/.test(stamp)) continue;
    const ymdh = stamp.slice(0, 10);
    if (ymdh < bj.ymdhCompact) continue;
    const hourNum = Number(stamp.slice(8, 10));
    const hourTotalMin = hourNum * 60;
    const isHourNight = hourTotalMin < sunriseMin || hourTotalMin >= sunsetMin;
    const isCurrentHour = hourly.length === 0 && ymdh === bj.ymdhCompact;
    hourly.push({
      stamp: ymdh,
      timeLabel: `${stamp.slice(8, 10)}:00`,
      degree: isCurrentHour ? Math.round(degree) : Math.round(temp),
      weather: isCurrentHour
        ? String(obs.weather_short || obs.weather || '').slice(0, 20)
        : String(item.weather_short || item.weather || '').slice(0, 20),
      weatherCode: isCurrentHour
        ? String(obs.weather_code || '').trim()
        : String(item.weather_code || '').trim(),
      windPower: String(item.wind_power || '').trim(),
      isNight: isCurrentHour ? isNightByRise(now, rise) : isHourNight,
    });
    if (hourly.length >= 24) break;
  }

  // 3. 解析七日预报：key '0' 往往是昨天，按 YYYY-MM-DD 过滤保留今日及之后最多 7 天
  const rawDaily =
    data.forecast_24h && typeof data.forecast_24h === 'object'
      ? Object.values(data.forecast_24h)
      : [];
  const daily = rawDaily
    .filter((item) => typeof item?.time === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.time))
    .sort((a, b) => a.time.localeCompare(b.time))
    .filter((item) => item.time >= bj.dateDash)
    .slice(0, 7)
    .map((item) => ({
      date: item.time,
      dayWeather: String(item.day_weather_short || item.day_weather || '').slice(0, 20),
      dayCode: String(item.day_weather_code || '').trim(),
      nightWeather: String(item.night_weather_short || item.night_weather || '').slice(0, 20),
      nightCode: String(item.night_weather_code || '').trim(),
      minDegree: parseFinite(item.min_degree),
      maxDegree: parseFinite(item.max_degree),
      windDirection: String(item.day_wind_direction || '').trim(),
      windPower: String(item.day_wind_power || '').trim(),
    }));

  // 4. 解析国标空气质量（兼容 pm25 与 pm2.5 字段）
  const rawAir = data.air && typeof data.air === 'object' ? data.air : null;
  const aqiVal = parseFinite(rawAir?.aqi);
  const air =
    rawAir && aqiVal !== null
      ? {
          aqi: Math.round(aqiVal),
          aqiLevel: parseFinite(rawAir.aqi_level),
          aqiName: String(rawAir.aqi_name || '').slice(0, 12),
          pm25: String(rawAir.pm25 ?? rawAir['pm2.5'] ?? '').trim(),
          pm10: String(rawAir.pm10 ?? '').trim(),
          o3: String(rawAir.o3 ?? '').trim(),
          no2: String(rawAir.no2 ?? '').trim(),
        }
      : null;

  // 5. 解析官方气象预警（兼容数组或字典）
  const rawAlarms = Array.isArray(data.alarm)
    ? data.alarm
    : data.alarm && typeof data.alarm === 'object'
      ? Object.values(data.alarm)
      : [];
  const alarms = rawAlarms
    .filter((item) => item && (item.type_name || item.info || item.detail))
    .slice(0, 3)
    .map((item) => ({
      typeName: String(item.type_name || item.type || '气象预警').slice(0, 20),
      levelName: String(item.level_name || item.level || '').slice(0, 12),
      detail: String(item.detail || item.info || '').slice(0, 240),
    }));

  // 6. 精选 4 项实用生活指数
  const idxRoot = data.index && typeof data.index === 'object' ? data.index : {};
  const indexKeys = [
    ['clothes', '穿衣'],
    ['umbrella', '雨伞'],
    ['ultraviolet', '紫外线'],
    ['comfort', '舒适度'],
  ];
  const indices = [];
  for (const [key, fallbackName] of indexKeys) {
    const entry = idxRoot[key];
    if (!entry || (!entry.info && !entry.detail)) continue;
    indices.push({
      key,
      name: String(entry.name || fallbackName).slice(0, 12),
      info: String(entry.info || '').slice(0, 20),
      detail: String(entry.detail || '').slice(0, 120),
    });
  }

  const todayItem = daily[0] || null;
  const humidity = parseFinite(obs.humidity);
  const pressure = parseFinite(obs.pressure);

  return {
    cityId: location.id,
    locationLabel: location.label,
    fetchedAt: now,
    updateClock: formatUpdateClock(obs.update_time) || bj.hm,
    observe: {
      degree: Math.round(degree),
      weather: String(obs.weather_short || obs.weather || '未知').slice(0, 20),
      weatherFull: String(obs.weather || obs.weather_short || '').slice(0, 24),
      weatherCode: String(obs.weather_code || '').trim(),
      humidity: humidity !== null ? Math.round(humidity) : null,
      pressure: pressure !== null ? Math.round(pressure) : null,
      precipitation: String(obs.precipitation ?? '0').trim(),
      windDirection: String(obs.wind_direction_name || '').slice(0, 12),
      windPower: String(obs.wind_power || '').slice(0, 12),
    },
    todayMin: todayItem?.minDegree ?? null,
    todayMax: todayItem?.maxDegree ?? null,
    air,
    rise,
    alarms,
    hourly,
    daily,
    indices,
  };
}

/**
 * 通过 PinPage net_fetch 请求指定城市的腾讯天气完整报文。
 */
export async function fetchTencentWeather(location) {
  if (!location?.province || !location?.city) {
    throw new Error('城市参数无效');
  }
  const params = new URLSearchParams({
    source: 'pc',
    weather_type: 'observe|forecast_1h|forecast_24h|air|alarm|tips|rise|index',
    province: location.province,
    city: location.city,
  });
  if (location.county) {
    params.set('county', location.county);
  }
  const url = `${WEATHER_API}?${params.toString()}`;
  const payload = await hostFetchJson(url);
  return parseTencentWeather(payload, location);
}

/**
 * 通过腾讯 city/like 接口联网检索中文省市区县；若关键词为拼音且未命中则补充本地字典匹配。
 */
export async function searchTencentCities(keyword) {
  const clean = String(keyword || '').trim();
  if (!clean) return [];
  const url = `${CITY_SEARCH_API}?source=pc&city=${encodeURIComponent(clean)}`;
  const payload = await hostFetchJson(url);
  const remote = parseTencentCityList(payload);
  if (remote.length > 0) return remote;
  const lower = clean.toLowerCase();
  return CN_CITIES.filter((item) => item[2].includes(lower))
    .slice(0, 8)
    .map((item) => buildCityRecord(item[0], item[1]))
    .filter(Boolean);
}
