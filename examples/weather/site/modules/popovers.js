/**
 * 文件功能：渲染天气工具的城市管理、工具设置与气象预警详情浮层。
 */

import { HOT_CITIES } from '../data/cn-cities.js';

/**
 * 渲染城市搜索结果、已保存城市及常用城市快捷标签。
 */
export function renderCityPopover(dom, state, runtime, actions) {
  const showSearch = Boolean(dom.citySearchInput.value.trim());
  dom.citySearchResults.hidden = !showSearch;
  dom.citySearchHint.textContent = runtime.searchHint;

  if (showSearch) {
    const resultNodes = runtime.searchResults.map((item) => {
      const row = document.createElement('div');
      row.className = 'city-option-row';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'city-pick-btn';
      const title = document.createElement('span');
      title.textContent = item.label;
      const sub = document.createElement('span');
      sub.className = 'city-sub';
      sub.textContent = item.province === item.city ? '直辖市' : item.province;
      btn.append(title, sub);
      btn.addEventListener('click', () => actions.onChooseCity(item));
      row.append(btn);
      return row;
    });
    dom.citySearchResults.replaceChildren(...resultNodes);
  }

  const savedNodes = state.cities.map((item) => {
    const row = document.createElement('div');
    row.className = `city-option-row${item.id === state.selectedCityId ? ' is-active' : ''}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'city-pick-btn';
    const title = document.createElement('span');
    title.textContent = item.label;
    const sub = document.createElement('span');
    sub.className = 'city-sub';
    const cached = state.cache?.[item.id];
    sub.textContent = cached
      ? `${cached.observe.degree}° ${cached.observe.weather}`
      : item.province;
    btn.append(title, sub);
    btn.addEventListener('click', () => actions.onChooseCity(item));
    row.append(btn);

    if (state.cities.length > 1) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'city-remove-btn';
      del.textContent = '移除';
      del.addEventListener('click', () => actions.onRemoveCity(item));
      row.append(del);
    }
    return row;
  });
  dom.savedCitiesList.replaceChildren(...savedNodes);

  const hotNodes = HOT_CITIES.map((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hot-city-chip';
    btn.textContent = item.label;
    btn.addEventListener('click', () => actions.onChooseCity(item));
    return btn;
  });
  dom.hotCitiesWrap.replaceChildren(...hotNodes);
}

/**
 * 渲染主题、自动刷新、微光、极简模式与腾讯天气域名授权状态。
 */
export function renderSettingsPopover(dom, state, runtime) {
  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.themeChoice === state.theme);
  });
  document.querySelectorAll('[data-interval-choice]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.intervalChoice) === state.intervalMin);
  });
  dom.glowToggleBtn.setAttribute('aria-pressed', String(state.ambientGlow));
  dom.glowToggleBtn.textContent = state.ambientGlow ? '开启' : '关闭';
  dom.hideHeaderToggleBtn.setAttribute('aria-pressed', String(state.hideHeader));
  dom.hideHeaderToggleBtn.textContent = state.hideHeader ? '开启' : '关闭';

  if (!runtime.inHost) {
    dom.grantStatusText.textContent = 'wis.qq.com · 浏览器预览模式';
    dom.grantActionBtn.disabled = true;
    dom.grantActionBtn.textContent = '需宿主';
  } else if (!runtime.netSupported) {
    dom.grantStatusText.textContent = '宿主未提供 netFetch 能力';
    dom.grantActionBtn.disabled = true;
    dom.grantActionBtn.textContent = '不支持';
  } else if (runtime.hasGrant) {
    dom.grantStatusText.textContent = 'wis.qq.com · 已授权（腾讯天气）';
    dom.grantActionBtn.disabled = false;
    dom.grantActionBtn.textContent = '撤销授权';
  } else {
    dom.grantStatusText.textContent = 'wis.qq.com · 未授权';
    dom.grantActionBtn.disabled = false;
    dom.grantActionBtn.textContent = '点击授权';
  }
}

/**
 * 渲染当前城市气象预警详细列表。
 */
export function renderAlarmPopover(dom, weather) {
  const alarms = Array.isArray(weather?.alarms) ? weather.alarms : [];
  const items = alarms.map((alarm) => {
    const box = document.createElement('div');
    box.className = 'alarm-detail-item';
    const title = document.createElement('div');
    title.className = 'alarm-detail-title';
    title.textContent = `${alarm.typeName}${alarm.levelName ? `（${alarm.levelName}）` : ''}`;
    const body = document.createElement('div');
    body.className = 'alarm-detail-body';
    body.textContent = alarm.detail || '请注意当地气象部门最新发布的预警信息。';
    box.append(title, body);
    return box;
  });
  dom.alarmDetailList.replaceChildren(...items);
}
