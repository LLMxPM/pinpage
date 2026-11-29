/**
 * 文件功能：映射腾讯天气/中国气象局编码至图标类型与氛围色调，处理国标 AQI 等级与中文星期显示。
 */

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/**
 * 将腾讯天气两位或三位 weather_code 及天气文本映射为统一图标分类键。
 */
export function resolveWeatherVisual(code, weatherText = '', isNight = false) {
  const key = String(code ?? '')
    .trim()
    .padStart(2, '0');
  const text = String(weatherText || '');

  let category = 'cloudy';
  if (key === '00') category = 'clear';
  else if (key === '01') category = 'partly-cloudy';
  else if (key === '02') category = 'cloudy';
  else if (key === '03' || key === '07' || key === '08' || key === '21') category = 'rain-light';
  else if (['09', '10', '11', '12', '22', '23', '24', '25', '301'].includes(key)) {
    category = 'rain-heavy';
  } else if (key === '04' || key === '05') category = 'thunder';
  else if (key === '06' || key === '19') category = 'sleet';
  else if (['13', '14', '15', '16', '17', '26', '27', '28', '302'].includes(key)) {
    category = 'snow';
  } else if (key === '18' || key === '32' || key === '49' || key === '57' || key === '58') {
    category = 'fog';
  } else if (key === '53' || key === '54' || key === '55' || key === '56') category = 'haze';
  else if (['20', '29', '30', '31'].includes(key)) category = 'dust';
  else if (text.includes('雷')) category = 'thunder';
  else if (text.includes('雪')) category = 'snow';
  else if (text.includes('雨'))
    category = text.includes('大') || text.includes('暴') ? 'rain-heavy' : 'rain-light';
  else if (text.includes('雾')) category = 'fog';
  else if (text.includes('霾')) category = 'haze';
  else if (text.includes('沙') || text.includes('尘')) category = 'dust';
  else if (text.includes('晴')) category = 'clear';
  else if (text.includes('云')) category = 'partly-cloudy';

  let atmosphere = 'cloudy';
  if (isNight && (category === 'clear' || category === 'partly-cloudy')) {
    atmosphere = 'night';
  } else if (category === 'clear' || category === 'partly-cloudy') {
    atmosphere = 'sunny';
  } else if (
    category === 'rain-light' ||
    category === 'rain-heavy' ||
    category === 'thunder' ||
    category === 'sleet'
  ) {
    atmosphere = 'rain';
  } else if (category === 'snow') {
    atmosphere = 'snow';
  } else if (category === 'dust' || category === 'haze') {
    atmosphere = 'haze';
  }

  return { category, atmosphere, isNight: Boolean(isNight) };
}

/**
 * 结合当前北京时间与日出日落时间判断当前是否为夜晚。
 */
export function isNightByRise(now = Date.now(), rise = null) {
  const bj = new Date(now + 8 * 3600000);
  const currentMin = bj.getUTCHours() * 60 + bj.getUTCMinutes();
  const parseHm = (str) => {
    const m = /^(\d{2}):(\d{2})$/.exec(String(str || '').trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const sunrise = parseHm(rise?.sunrise) ?? 360;
  const sunset = parseHm(rise?.sunset) ?? 1080;
  return currentMin < sunrise || currentMin >= sunset;
}

/**
 * 返回国标 AQI 文案与语义等级样式类。
 */
export function getAqiMeta(aqi, rawName = '') {
  const value = Number(aqi);
  if (!Number.isFinite(value) || value < 0) {
    return { valueText: '--', label: '', levelClass: 'is-muted' };
  }
  const cleanName = String(rawName || '').trim();
  let label = cleanName;
  let levelClass = 'is-good';
  if (value <= 50) {
    label = label || '优';
    levelClass = 'is-good';
  } else if (value <= 100) {
    label = label || '良';
    levelClass = 'is-fair';
  } else if (value <= 150) {
    label = label || '轻度';
    levelClass = 'is-mild';
  } else {
    label = label || (value <= 200 ? '中度' : '重度');
    levelClass = 'is-bad';
  }
  return {
    valueText: String(Math.round(value)),
    label,
    levelClass,
  };
}

/**
 * 将 YYYY-MM-DD 日期串格式化为「今天 / 明天 / 周几」。
 */
export function formatDayLabel(dateStr, todayStr) {
  if (dateStr === todayStr) return '今天';
  const [y, m, d] = String(dateStr || '')
    .split('-')
    .map(Number);
  const [ty, tm, td] = String(todayStr || '')
    .split('-')
    .map(Number);
  if (!y || !m || !d) return String(dateStr || '');
  const targetMs = Date.UTC(y, m - 1, d);
  if (ty && tm && td) {
    const todayMs = Date.UTC(ty, tm - 1, td);
    if (Math.round((targetMs - todayMs) / 86400000) === 1) return '明天';
  }
  return WEEKDAYS[new Date(targetMs).getUTCDay()] || dateStr;
}
