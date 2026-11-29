/**
 * 文件功能：桌面天气工具主入口与调度器，统筹宿主能力探测、首次 IP 定位、腾讯天气渲染、缓存轮询与断点切换。
 */

import { searchLocalCities } from './data/cn-cities.js';
import {
  attachHorizontalScroll,
  computeRangeBar,
  renderHourlyChartSvg,
  updateStripMask,
} from './modules/chart.js';
import {
  detectHostNet,
  refreshNetGrants,
  requestWeatherGrant,
  revokeWeatherGrant,
} from './modules/host-net.js';
import { createUiIcon, createWeatherIcon } from './modules/icons.js';
import {
  renderAlarmPopover,
  renderCityPopover,
  renderSettingsPopover,
} from './modules/popovers.js';
import {
  beijingDateParts,
  DATA_SOURCE,
  fetchTencentWeather,
  locateCityByIp,
  searchTencentCities,
} from './modules/provider.js';
import { defaults, loadState, saveState, THEME_ORDER, upsertCity } from './modules/store.js';
import {
  formatDayLabel,
  getAqiMeta,
  isNightByRise,
  resolveWeatherVisual,
} from './modules/weather-codes.js';

const THEME_LABELS = {
  'glass-light': '浅色磨砂',
  'glass-dark': '深色磨砂',
  'paper-warm': '暖纸',
};

const restored = loadState();
const state = restored.state;

const runtime = {
  inHost: false,
  netSupported: false,
  hasGrant: false,
  grantId: null,
  loading: false,
  locating: false,
  failures: 0,
  timer: null,
  noticeTimer: null,
  revision: 0,
  activePopover: null, // 'city' | 'settings' | 'alarm' | null
  searchTimer: null,
  searchResults: [],
  searchHint: '',
  notice: restored.available ? '' : '本地存储不可用，设置将在关闭后重置。',
  noticeTone: restored.available ? '' : 'is-warn',
  layout: {
    isSplit: false,
    isFocusBar: false,
    isMini: false,
  },
};

const dom = {
  shell: document.getElementById('deskShell'),
  cityTriggerBtn: document.getElementById('cityTriggerBtn'),
  cityPinIcon: document.getElementById('cityPinIcon'),
  currentCityLabel: document.getElementById('currentCityLabel'),
  cityChevronIcon: document.getElementById('cityChevronIcon'),
  headerMeta: document.getElementById('headerMeta'),
  refreshBtn: document.getElementById('refreshBtn'),
  themeBtn: document.getElementById('themeBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
  miniCityBtn: document.getElementById('miniCityBtn'),
  miniRefreshBtn: document.getElementById('miniRefreshBtn'),
  miniSettingsBtn: document.getElementById('miniSettingsBtn'),
  noticeBanner: document.getElementById('noticeBanner'),
  gateView: document.getElementById('gateView'),
  gateIconSlot: document.getElementById('gateIconSlot'),
  gateTitle: document.getElementById('gateTitle'),
  gateDesc: document.getElementById('gateDesc'),
  grantWeatherBtn: document.getElementById('grantWeatherBtn'),
  gateSwitchCityBtn: document.getElementById('gateSwitchCityBtn'),
  weatherContent: document.getElementById('weatherContent'),
  alarmPill: document.getElementById('alarmPill'),
  alarmIconSlot: document.getElementById('alarmIconSlot'),
  alarmText: document.getElementById('alarmText'),
  heroIconSlot: document.getElementById('heroIconSlot'),
  heroTemp: document.getElementById('heroTemp'),
  heroWeather: document.getElementById('heroWeather'),
  heroRange: document.getElementById('heroRange'),
  miniSubLine: document.getElementById('miniSubLine'),
  heroSunCol: document.getElementById('heroSunCol'),
  sunriseIconSlot: document.getElementById('sunriseIconSlot'),
  sunriseText: document.getElementById('sunriseText'),
  sunsetIconSlot: document.getElementById('sunsetIconSlot'),
  sunsetText: document.getElementById('sunsetText'),
  metricAqi: document.getElementById('metricAqi'),
  metricHumidity: document.getElementById('metricHumidity'),
  metricWind: document.getElementById('metricWind'),
  focusCompactList: document.getElementById('focusCompactList'),
  splitTipsStrip: document.getElementById('splitTipsStrip'),
  hourlyPane: document.getElementById('hourlyPane'),
  dailyPane: document.getElementById('dailyPane'),
  indicesPane: document.getElementById('indicesPane'),
  hourlyChartHost: document.getElementById('hourlyChartHost'),
  hourlyStrip: document.getElementById('hourlyStrip'),
  dailyList: document.getElementById('dailyList'),
  indicesGrid: document.getElementById('indicesGrid'),
  cityPopover: document.getElementById('cityPopover'),
  popLocateBtn: document.getElementById('popLocateBtn'),
  cityPopCloseBtn: document.getElementById('cityPopCloseBtn'),
  citySearchInput: document.getElementById('citySearchInput'),
  citySearchHint: document.getElementById('citySearchHint'),
  citySearchResults: document.getElementById('citySearchResults'),
  savedCitiesList: document.getElementById('savedCitiesList'),
  hotCitiesWrap: document.getElementById('hotCitiesWrap'),
  settingsPopover: document.getElementById('settingsPopover'),
  settingsCloseBtn: document.getElementById('settingsCloseBtn'),
  glowToggleBtn: document.getElementById('glowToggleBtn'),
  hideHeaderToggleBtn: document.getElementById('hideHeaderToggleBtn'),
  grantStatusText: document.getElementById('grantStatusText'),
  grantActionBtn: document.getElementById('grantActionBtn'),
  alarmPopover: document.getElementById('alarmPopover'),
  alarmCloseBtn: document.getElementById('alarmCloseBtn'),
  alarmDetailList: document.getElementById('alarmDetailList'),
};

/**
 * 挂载全部固定工具栏与浮层矢量图标。
 */
function mountStaticIcons() {
  dom.cityPinIcon.replaceChildren(createUiIcon('pin'));
  dom.cityChevronIcon.replaceChildren(createUiIcon('chevronDown'));
  dom.refreshBtn.replaceChildren(createUiIcon('refresh'));
  dom.themeBtn.replaceChildren(createUiIcon('theme'));
  dom.settingsBtn.replaceChildren(createUiIcon('settings'));
  dom.miniCityBtn.replaceChildren(createUiIcon('switchCity'));
  dom.miniRefreshBtn.replaceChildren(createUiIcon('refresh'));
  dom.miniSettingsBtn.replaceChildren(createUiIcon('settings'));
  dom.sunriseIconSlot.replaceChildren(createUiIcon('sunrise'));
  dom.sunsetIconSlot.replaceChildren(createUiIcon('sunset'));
  dom.gateIconSlot.replaceChildren(createUiIcon('shield'));
  dom.alarmIconSlot.replaceChildren(createUiIcon('alert'));
  dom.cityPopCloseBtn.replaceChildren(createUiIcon('close'));
  dom.settingsCloseBtn.replaceChildren(createUiIcon('close'));
  dom.alarmCloseBtn.replaceChildren(createUiIcon('close'));
}

/**
 * 获取当前选中的城市记录。
 */
function currentCity() {
  return (
    state.cities.find((item) => item.id === state.selectedCityId) ||
    state.cities[0] ||
    defaults().cities[0]
  );
}

/**
 * 保存状态并在失败时更新提示栏。
 */
function persist() {
  if (!saveState(state)) {
    setNotice('本地存储写入失败，当前偏好在重开后可能丢失。', 'is-warn');
  }
}

/**
 * 更新顶部提示消息，并支持指定毫秒数后自动淡出清除。
 */
function setNotice(text, tone = '', autoHideMs = 0) {
  clearTimeout(runtime.noticeTimer);
  runtime.noticeTimer = null;
  runtime.notice = text;
  runtime.noticeTone = tone;
  if (text && autoHideMs > 0) {
    runtime.noticeTimer = setTimeout(() => {
      if (runtime.notice === text) {
        runtime.notice = '';
        runtime.noticeTone = '';
        runtime.noticeTimer = null;
        renderChrome();
      }
    }, autoHideMs);
  }
}

/**
 * 格式化缓存时间距今提示。
 */
function formatAgeText(fetchedAt, clock = '') {
  if (!Number.isFinite(fetchedAt) || fetchedAt <= 0) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - fetchedAt) / 60000));
  if (diffMin < 1) return clock ? `${clock} 刚更新` : '刚刚更新';
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}小时前`;
  return `${Math.floor(diffHour / 24)}天前`;
}

/**
 * 渲染顶部提示栏与外壳主题、断点、氛围类名。
 */
function renderChrome() {
  const city = currentCity();
  const weather = state.cache?.[city.id] || null;
  const isNight = weather ? isNightByRise(Date.now(), weather.rise) : isNightByRise(Date.now());
  const visual = weather
    ? resolveWeatherVisual(weather.observe.weatherCode, weather.observe.weather, isNight)
    : { category: 'cloudy', atmosphere: isNight ? 'night' : 'cloudy', isNight };

  const minimal = Boolean(state.hideHeader || runtime.layout.isMini);
  dom.shell.dataset.theme = state.theme;
  dom.shell.dataset.glow = String(state.ambientGlow);
  dom.shell.dataset.atmosphere = visual.atmosphere;
  dom.shell.classList.toggle('is-split', runtime.layout.isSplit);
  dom.shell.classList.toggle('is-focus-bar', runtime.layout.isFocusBar);
  dom.shell.classList.toggle('is-mini-window', runtime.layout.isMini);
  dom.shell.classList.toggle('is-minimal', minimal);
  dom.shell.classList.toggle('is-popover-open', Boolean(runtime.activePopover));

  dom.currentCityLabel.textContent = city.label;
  if (runtime.locating) {
    dom.headerMeta.textContent = '定位中';
    dom.headerMeta.title = '正在通过 IP 识别当前城市';
  } else if (weather) {
    const shortClock = weather.updateClock || beijingDateParts(weather.fetchedAt).hm;
    dom.headerMeta.textContent = shortClock;
    dom.headerMeta.title = `${formatAgeText(weather.fetchedAt, weather.updateClock)} · ${DATA_SOURCE}`;
  } else {
    dom.headerMeta.textContent = '';
    dom.headerMeta.title = DATA_SOURCE;
  }

  dom.refreshBtn.classList.toggle('is-spinning', runtime.loading);
  dom.miniRefreshBtn.classList.toggle('is-spinning', runtime.loading);

  if (runtime.notice) {
    dom.noticeBanner.hidden = false;
    dom.noticeBanner.textContent = runtime.notice;
    dom.noticeBanner.className = `notice-banner ${runtime.noticeTone}`.trim();
  } else {
    dom.noticeBanner.hidden = true;
    dom.noticeBanner.textContent = '';
  }
}

/**
 * 渲染未授权或浏览器降级引导面板，有缓存时仍优先展示天气内容。
 */
function renderGateOrWeather() {
  const city = currentCity();
  const weather = state.cache?.[city.id] || null;

  if (weather) {
    dom.gateView.hidden = true;
    dom.weatherContent.hidden = false;
    renderWeatherData(city, weather);
    return;
  }

  dom.weatherContent.hidden = true;
  dom.gateView.hidden = false;

  if (!runtime.inHost) {
    dom.gateTitle.textContent = `${city.label} · 需在 PinPage 中运行`;
    dom.gateDesc.textContent =
      '当前为普通浏览器预览，无法调用 PinPage 宿主网络代理访问腾讯天气接口。请在桌面 PinPage 中打开此工具并授权连接。';
    dom.grantWeatherBtn.hidden = true;
    dom.gateSwitchCityBtn.hidden = false;
    return;
  }

  if (!runtime.netSupported) {
    dom.gateTitle.textContent = '需要更新 PinPage 宿主';
    dom.gateDesc.textContent =
      '当前运行环境未提供 netFetch: 1 网络代理能力，请升级 PinPage 后重试。';
    dom.grantWeatherBtn.hidden = true;
    dom.gateSwitchCityBtn.hidden = true;
    return;
  }

  if (!runtime.hasGrant) {
    dom.gateTitle.textContent = `获取「${city.label}」实时天气`;
    dom.gateDesc.textContent =
      '数据来源为腾讯天气（wis.qq.com）。点击下方按钮批准该域名的一次性受控网络访问即可加载实时天气与预报。';
    dom.grantWeatherBtn.hidden = false;
    dom.grantWeatherBtn.disabled = runtime.loading;
    dom.grantWeatherBtn.textContent = runtime.loading ? '连接中...' : '授权连接腾讯天气';
    dom.gateSwitchCityBtn.hidden = false;
    return;
  }

  dom.gateTitle.textContent = runtime.loading
    ? `正在加载 ${city.label} 天气...`
    : `${city.label} 暂无缓存天气`;
  dom.gateDesc.textContent = runtime.loading
    ? '正在请求腾讯天气实况、逐小时趋势与七日预报。'
    : '点击刷新以重新获取当前城市实时天气。';
  dom.grantWeatherBtn.hidden = runtime.loading;
  dom.grantWeatherBtn.disabled = false;
  dom.grantWeatherBtn.textContent = '重新获取天气';
  dom.gateSwitchCityBtn.hidden = false;
}

/**
 * 渲染实况、预警、指标、逐小时、七日及生活指数界面。
 */
function renderWeatherData(city, weather) {
  const isNight = isNightByRise(Date.now(), weather.rise);
  const visual = resolveWeatherVisual(
    weather.observe.weatherCode,
    weather.observe.weather,
    isNight,
  );
  dom.heroIconSlot.replaceChildren(createWeatherIcon(visual.category, isNight));
  dom.heroTemp.textContent = String(weather.observe.degree);
  dom.heroWeather.textContent = weather.observe.weather;

  const hasRange = weather.todayMin !== null && weather.todayMax !== null;
  dom.heroRange.textContent = hasRange ? `${weather.todayMin}° ~ ${weather.todayMax}°` : '';

  const aqiMeta = getAqiMeta(weather.air?.aqi, weather.air?.aqiName);
  const miniParts = [city.label, weather.observe.weather];
  if (hasRange) miniParts.push(`${weather.todayMin}/${weather.todayMax}°`);
  if (weather.air) miniParts.push(`${aqiMeta.label || 'AQI'}${aqiMeta.valueText}`);
  dom.miniSubLine.textContent = miniParts.join(' · ');

  // 官方预警胶囊
  if (Array.isArray(weather.alarms) && weather.alarms.length > 0) {
    const first = weather.alarms[0];
    dom.alarmPill.hidden = false;
    dom.alarmText.textContent = `${first.typeName}${first.levelName ? ` · ${first.levelName}` : ''}`;
  } else {
    dom.alarmPill.hidden = true;
  }

  // 核心指标胶囊
  if (weather.air) {
    dom.metricAqi.textContent = `空气 ${aqiMeta.valueText} ${aqiMeta.label}`.trim();
    dom.metricAqi.className = `metric-chip ${aqiMeta.levelClass}`;
  } else {
    dom.metricAqi.textContent = '空气 --';
    dom.metricAqi.className = 'metric-chip';
  }
  dom.metricHumidity.textContent =
    weather.observe.humidity !== null ? `湿度 ${weather.observe.humidity}%` : '湿度 --';
  const windStr =
    `${weather.observe.windDirection || '风力'} ${weather.observe.windPower ? `${weather.observe.windPower}级` : ''}`.trim();
  dom.metricWind.textContent = windStr || '风力 --';
  if (weather.rise?.sunrise && weather.rise?.sunset) {
    dom.heroSunCol.hidden = false;
    dom.sunriseText.textContent = weather.rise.sunrise;
    dom.sunsetText.textContent = weather.rise.sunset;
  } else {
    dom.heroSunCol.hidden = true;
  }

  // 置顶宽条右侧 3~4 个小时简报
  const focusNodes = weather.hourly.slice(0, 3).map((pt, idx) => {
    const slot = document.createElement('div');
    slot.className = 'focus-slot';
    const t = document.createElement('span');
    t.className = 'focus-slot-time';
    t.textContent = idx === 0 ? '现在' : pt.timeLabel;
    const ic = document.createElement('span');
    ic.className = 'focus-slot-icon';
    const pv = resolveWeatherVisual(pt.weatherCode, pt.weather, pt.isNight);
    ic.replaceChildren(createWeatherIcon(pv.category, pt.isNight));
    const deg = document.createElement('span');
    deg.className = 'focus-slot-temp';
    deg.textContent = `${pt.degree}°`;
    slot.append(t, ic, deg);
    return slot;
  });
  dom.focusCompactList.replaceChildren(...focusNodes);

  // 双栏左下角 2 条核心生活建议
  const tipNodes = weather.indices.slice(0, 2).map((item) => {
    const box = document.createElement('div');
    box.className = 'split-tip-item';
    const title = document.createElement('span');
    title.className = 'split-tip-title';
    title.textContent = item.name;
    const val = document.createElement('span');
    val.className = 'split-tip-val';
    val.textContent = item.info || item.detail;
    val.title = item.detail;
    box.append(title, val);
    return box;
  });
  dom.splitTipsStrip.replaceChildren(...tipNodes);

  // 单栏分页高亮
  document.querySelectorAll('.seg-tab').forEach((tab) => {
    const active = tab.dataset.tab === state.activeTab;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  dom.hourlyPane.hidden = state.activeTab !== 'hourly';
  dom.dailyPane.hidden = state.activeTab !== 'daily';
  dom.indicesPane.hidden = state.activeTab !== 'indices';

  // 逐小时折线与条带（9点等距采样避免末段文字拥挤）
  const svg = renderHourlyChartSvg(weather.hourly, 9);
  if (svg) {
    dom.hourlyChartHost.replaceChildren(svg);
  } else {
    dom.hourlyChartHost.replaceChildren();
  }
  const hourCards = weather.hourly.slice(0, 12).map((pt, idx) => {
    const card = document.createElement('div');
    card.className = 'hour-item';
    const time = document.createElement('span');
    time.className = 'hour-time';
    time.textContent = idx === 0 ? '现在' : pt.timeLabel;
    const icon = document.createElement('span');
    icon.className = 'hour-icon';
    const pv = resolveWeatherVisual(pt.weatherCode, pt.weather, pt.isNight);
    icon.replaceChildren(createWeatherIcon(pv.category, pt.isNight));
    const deg = document.createElement('span');
    deg.className = 'hour-temp';
    deg.textContent = `${pt.degree}°`;
    card.append(time, icon, deg);
    return card;
  });
  dom.hourlyStrip.replaceChildren(...hourCards);
  requestAnimationFrame(() => updateStripMask(dom.hourlyStrip));

  // 七日预报及全周统一温度条
  const mins = weather.daily.map((d) => d.minDegree).filter((v) => v !== null);
  const maxs = weather.daily.map((d) => d.maxDegree).filter((v) => v !== null);
  const globalMin = mins.length ? Math.min(...mins) : 0;
  const globalMax = maxs.length ? Math.max(...maxs) : 30;
  const todayStr = beijingDateParts().dateDash;

  const dayRows = weather.daily.map((day) => {
    const row = document.createElement('div');
    row.className = 'daily-row';

    const label = document.createElement('span');
    label.className = 'daily-day';
    label.textContent = formatDayLabel(day.date, todayStr);

    const icon = document.createElement('span');
    icon.className = 'daily-icon';
    const dv = resolveWeatherVisual(day.dayCode, day.dayWeather, false);
    icon.replaceChildren(createWeatherIcon(dv.category, false));

    const cond = document.createElement('span');
    cond.className = 'daily-cond';
    cond.textContent = day.dayWeather;

    const min = document.createElement('span');
    min.className = 'daily-min';
    min.textContent = day.minDegree !== null ? `${day.minDegree}°` : '--';

    const track = document.createElement('div');
    track.className = 'range-track';
    const fill = document.createElement('div');
    fill.className = 'range-fill';
    const bar = computeRangeBar(day.minDegree, day.maxDegree, globalMin, globalMax);
    fill.style.left = `${bar.leftPct}%`;
    fill.style.width = `${bar.widthPct}%`;
    track.append(fill);

    const max = document.createElement('span');
    max.className = 'daily-max';
    max.textContent = day.maxDegree !== null ? `${day.maxDegree}°` : '--';

    row.append(label, icon, cond, min, track, max);
    return row;
  });
  dom.dailyList.replaceChildren(...dayRows);

  // 生活指数网格
  const idxCards = weather.indices.map((item) => {
    const card = document.createElement('div');
    card.className = 'index-card';
    const head = document.createElement('div');
    head.className = 'index-head';
    const name = document.createElement('span');
    name.className = 'index-name';
    name.textContent = item.name;
    const val = document.createElement('span');
    val.className = 'index-val';
    val.textContent = item.info;
    head.append(name, val);
    const detail = document.createElement('div');
    detail.className = 'index-detail';
    detail.textContent = item.detail;
    card.append(head, detail);
    return card;
  });
  dom.indicesGrid.replaceChildren(...idxCards);
}

/**
 * 移除已保存的城市并按需触发当前焦点城市天气加载。
 */
function removeSavedCity(item) {
  state.cities = state.cities.filter((c) => c.id !== item.id);
  delete state.cache[item.id];
  if (state.selectedCityId === item.id) {
    state.selectedCityId = state.cities[0].id;
  }
  persist();
  renderAll();
  if (!state.cache?.[state.selectedCityId]) {
    void refreshWeather(false);
  }
}

/**
 * 统一重绘主画面和当前打开的浮层。
 */
function renderAll() {
  renderChrome();
  renderGateOrWeather();
  dom.cityPopover.hidden = runtime.activePopover !== 'city';
  dom.settingsPopover.hidden = runtime.activePopover !== 'settings';
  dom.alarmPopover.hidden = runtime.activePopover !== 'alarm';
  dom.cityTriggerBtn.setAttribute('aria-expanded', String(runtime.activePopover === 'city'));
  dom.settingsBtn.setAttribute('aria-expanded', String(runtime.activePopover === 'settings'));

  if (runtime.activePopover === 'city') {
    renderCityPopover(dom, state, runtime, {
      onChooseCity: chooseCity,
      onRemoveCity: removeSavedCity,
    });
  }
  if (runtime.activePopover === 'settings') renderSettingsPopover(dom, state, runtime);
  if (runtime.activePopover === 'alarm') renderAlarmPopover(dom, state.cache?.[currentCity().id]);
}

/**
 * 切换打开或关闭指定浮层（同一时间最多只开一个）。
 */
function togglePopover(name) {
  runtime.activePopover = runtime.activePopover === name ? null : name;
  renderAll();
  if (runtime.activePopover === 'city') {
    dom.citySearchInput.focus();
  }
}

/**
 * 选中或新增城市并拉取最新天气。
 */
function chooseCity(cityRecord) {
  if (!cityRecord?.id) return;
  upsertCity(state, cityRecord, false);
  runtime.activePopover = null;
  dom.citySearchInput.value = '';
  runtime.searchResults = [];
  runtime.searchHint = '';
  persist();
  renderAll();
  void refreshWeather(true);
}

/**
 * 调度定时轮询（隐藏降频至至少 60 分钟，失败指数退避）。
 */
function scheduleRefresh() {
  clearTimeout(runtime.timer);
  if (!state.intervalMin || !runtime.inHost || !runtime.hasGrant) return;
  const baseMin =
    document.visibilityState === 'visible' ? state.intervalMin : Math.max(60, state.intervalMin);
  const backoffMin = Math.min(180, baseMin * 2 ** Math.min(runtime.failures, 3));
  runtime.timer = setTimeout(
    () => {
      void refreshWeather(false);
    },
    backoffMin * 60 * 1000,
  );
}

/**
 * 拉取当前城市腾讯天气并缓存，同时隔离并发竞态。
 */
async function refreshWeather(manual = false) {
  if (!runtime.inHost || !runtime.netSupported || !runtime.hasGrant) {
    renderAll();
    return;
  }
  if (runtime.loading && !manual) return;

  const city = currentCity();
  const rev = ++runtime.revision;
  runtime.loading = true;
  if (manual) {
    setNotice('', '');
  }
  renderChrome();
  if (!state.cache?.[city.id]) renderGateOrWeather();

  try {
    const snapshot = await fetchTencentWeather(city);
    if (rev !== runtime.revision) return;
    state.cache[city.id] = snapshot;
    runtime.failures = 0;
    setNotice('', '');
    persist();
  } catch (error) {
    if (rev !== runtime.revision) return;
    if (error?.hostCode === 'errors.netNoGrant') {
      runtime.hasGrant = false;
      runtime.grantId = null;
      setNotice('腾讯天气域名授权已撤销或失效，请重新授权。', 'is-warn');
    } else {
      runtime.failures += 1;
      setNotice(
        state.cache?.[city.id] ? `${error.message}，当前展示缓存数据` : error.message,
        'is-error',
      );
    }
  } finally {
    if (rev === runtime.revision) {
      runtime.loading = false;
      renderAll();
      scheduleRefresh();
    }
  }
}

/**
 * 发起域名授权请求，批准后自动同步权限状态并加载天气。
 */
async function handleRequestGrant() {
  try {
    const grant = await requestWeatherGrant();
    if (!grant) {
      setNotice('你取消了腾讯天气连接授权', 'is-warn', 2600);
      renderAll();
      return;
    }
    const status = await refreshNetGrants();
    runtime.hasGrant = status.hasGrant;
    runtime.grantId = status.grantId;
    setNotice('', '');
    renderAll();
    if (runtime.hasGrant) {
      await refreshWeather(true);
    }
  } catch (error) {
    setNotice(error.message || '授权申请失败', 'is-error', 3500);
    renderAll();
  }
}

/**
 * 执行一次 IP 定位并将识别出的中文城市设为当前焦点城市。
 */
async function runIpLocate(isAutoInitial = false) {
  if (runtime.locating) return;
  runtime.locating = true;
  renderChrome();
  try {
    const located = await locateCityByIp();
    state.ipLocatedOnce = true;
    upsertCity(state, located, true);
    if (!isAutoInitial) {
      setNotice(
        located.fallback ? '未匹配国内城市，已默认切换为北京' : `已定位至：${located.label}`,
        '',
        2600,
      );
    }
    persist();
    renderAll();
    if (runtime.hasGrant) {
      await refreshWeather(true);
    }
  } catch {
    state.ipLocatedOnce = true;
    persist();
    if (!isAutoInitial) {
      setNotice('IP 定位失败，请手动搜索城市', 'is-warn', 3000);
    }
  } finally {
    runtime.locating = false;
    renderChrome();
  }
}

/**
 * 执行城市关键词检索（已授权走腾讯区县搜索，未授权自动降级本地拼音/中文城市库）。
 */
function handleCitySearchInput() {
  clearTimeout(runtime.searchTimer);
  const keyword = dom.citySearchInput.value.trim();
  if (!keyword) {
    runtime.searchResults = [];
    runtime.searchHint = '';
    if (runtime.activePopover === 'city') renderAll();
    return;
  }

  const localImmediate = searchLocalCities(keyword);
  runtime.searchResults = localImmediate;
  runtime.searchHint = runtime.hasGrant
    ? '正在匹配区县...'
    : '当前展示内置城市（授权后支持区县搜索）';
  if (runtime.activePopover === 'city') renderAll();

  if (!runtime.hasGrant) return;
  runtime.searchTimer = setTimeout(async () => {
    try {
      const remote = await searchTencentCities(keyword);
      if (dom.citySearchInput.value.trim() !== keyword) return;
      runtime.searchResults = remote.length ? remote : localImmediate;
      runtime.searchHint = runtime.searchResults.length ? '' : '未找到匹配城市或区县';
      if (runtime.activePopover === 'city') renderAll();
    } catch {
      if (dom.citySearchInput.value.trim() !== keyword) return;
      runtime.searchHint = localImmediate.length
        ? '在线搜索暂不可用，已展示本地匹配'
        : '未找到匹配城市';
      if (runtime.activePopover === 'city') renderAll();
    }
  }, 320);
}

/**
 * 依据宿主容器实际 CSS 宽高切换窗口布局断点。
 */
function updateLayoutBreakpoints() {
  const rect = dom.shell.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  const isMini = (width > 0 && width <= 240) || (height > 0 && height <= 120);
  const isFocusBar = !isMini && height > 0 && height <= 185;
  const isSplit = !isMini && !isFocusBar && width >= 500;

  if (
    runtime.layout.isMini !== isMini ||
    runtime.layout.isFocusBar !== isFocusBar ||
    runtime.layout.isSplit !== isSplit
  ) {
    runtime.layout = { isMini, isFocusBar, isSplit };
    renderChrome();
  }
  updateStripMask(dom.hourlyStrip);
}

/**
 * 绑定所有用户交互事件与尺寸/可见性监听。
 */
function bindEvents() {
  dom.cityTriggerBtn.addEventListener('click', () => togglePopover('city'));
  dom.miniCityBtn.addEventListener('click', () => togglePopover('city'));
  dom.gateSwitchCityBtn.addEventListener('click', () => togglePopover('city'));
  dom.cityPopCloseBtn.addEventListener('click', () => togglePopover('city'));

  dom.settingsBtn.addEventListener('click', () => togglePopover('settings'));
  dom.miniSettingsBtn.addEventListener('click', () => togglePopover('settings'));
  dom.settingsCloseBtn.addEventListener('click', () => togglePopover('settings'));

  dom.alarmPill.addEventListener('click', () => togglePopover('alarm'));
  dom.alarmCloseBtn.addEventListener('click', () => togglePopover('alarm'));

  dom.popLocateBtn.addEventListener('click', () => void runIpLocate(false));
  dom.refreshBtn.addEventListener('click', () => void refreshWeather(true));
  dom.miniRefreshBtn.addEventListener('click', () => void refreshWeather(true));

  dom.grantWeatherBtn.addEventListener('click', () => void handleRequestGrant());
  dom.grantActionBtn.addEventListener('click', async () => {
    if (runtime.hasGrant && runtime.grantId) {
      await revokeWeatherGrant(runtime.grantId);
      const status = await refreshNetGrants();
      runtime.hasGrant = status.hasGrant;
      runtime.grantId = status.grantId;
      setNotice('已撤销腾讯天气网络授权', 'is-warn', 2600);
      renderAll();
    } else {
      await handleRequestGrant();
    }
  });

  dom.themeBtn.addEventListener('click', () => {
    const idx = THEME_ORDER.indexOf(state.theme);
    state.theme = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    persist();
    setNotice(`已切换为${THEME_LABELS[state.theme]}`, '', 1800);
    renderAll();
  });

  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.theme = btn.dataset.themeChoice;
      persist();
      renderAll();
    });
  });

  document.querySelectorAll('[data-interval-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.intervalMin = Number(btn.dataset.intervalChoice);
      persist();
      renderAll();
      scheduleRefresh();
    });
  });

  dom.glowToggleBtn.addEventListener('click', () => {
    state.ambientGlow = !state.ambientGlow;
    persist();
    renderAll();
  });

  dom.hideHeaderToggleBtn.addEventListener('click', () => {
    state.hideHeader = !state.hideHeader;
    persist();
    renderAll();
  });

  document.querySelectorAll('.seg-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.activeTab = tab.dataset.tab;
      persist();
      renderAll();
    });
  });

  dom.citySearchInput.addEventListener('input', handleCitySearchInput);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && runtime.activePopover) {
      runtime.activePopover = null;
      renderAll();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const weather = state.cache?.[currentCity().id];
      const stale = !weather || Date.now() - weather.fetchedAt > 15 * 60 * 1000;
      if (stale && runtime.hasGrant) {
        void refreshWeather(false);
      } else {
        renderChrome();
      }
      scheduleRefresh();
    }
  });

  attachHorizontalScroll(dom.hourlyStrip);

  const observer = new ResizeObserver(updateLayoutBreakpoints);
  observer.observe(dom.shell);
  window.addEventListener('beforeunload', () => {
    clearTimeout(runtime.timer);
    clearTimeout(runtime.searchTimer);
    clearTimeout(runtime.noticeTimer);
    observer.disconnect();
  });
}

/**
 * 启动天气工具：挂载图标、探测宿主网络授权、触发首次 IP 定位与天气加载。
 */
async function init() {
  mountStaticIcons();
  bindEvents();
  updateLayoutBreakpoints();
  renderAll();

  try {
    const hostState = await detectHostNet();
    runtime.inHost = hostState.inHost;
    runtime.netSupported = hostState.supported;
    runtime.hasGrant = hostState.hasGrant;
    runtime.grantId = hostState.grantId;
  } catch (error) {
    setNotice(error.message || '宿主环境探测失败', 'is-error');
  }
  renderAll();

  if (!state.ipLocatedOnce) {
    await runIpLocate(true);
  }
  if (runtime.hasGrant) {
    const cached = state.cache?.[currentCity().id];
    const shouldRefresh = !cached || Date.now() - cached.fetchedAt > 10 * 60 * 1000;
    if (shouldRefresh) {
      await refreshWeather(false);
    } else {
      scheduleRefresh();
    }
  }
}

void init();
