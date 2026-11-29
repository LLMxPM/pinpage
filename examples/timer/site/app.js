/**
 * 文件功能：时间工具桌面小组件主入口与调度器。
 * 说明：负责计时/时钟/秒表调度、方案 B 时长轻浮层切换、极简右上角微控件以及三档窗口断点响应。
 */

import {
  elapsedAt,
  formatDuration,
  remainingAt,
  restoreStopwatch,
  restoreTimer,
  settleTimer,
} from './modules/time-state.js';
import { recordSession, renderRecords } from './modules/records.js';
import {
  applyPreferencesToDom,
  loadPreferences,
  savePreferences,
  THEME_ORDER,
} from './modules/settings.js';
import { createClockController } from './modules/clock.js';
import { createIcon } from './modules/icons.js';

const TIMER_KEY = 'pinpage-timer-v1';
const TOOLS_KEY = 'pinpage-time-tools-v1';
const MODE_ORDER = ['timer', 'clock', 'stopwatch'];
const MODE_NAMES = { timer: '计时', clock: '时钟', stopwatch: '秒表' };

/**
 * 安全读取 JSON 缓存，失败返回 null。
 */
function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

const savedTools = readJson(TOOLS_KEY);
const timer = restoreTimer(readJson(TIMER_KEY));
const stopwatch = restoreStopwatch(savedTools?.stopwatch);
const prefs = loadPreferences();

let mode = MODE_ORDER.includes(savedTools?.mode) ? savedTools.mode : 'timer';
let sound = savedTools?.sound === true;
let audioCtx = null;
let refreshTickId = null;
let recordDay = new Date().toDateString();
let pendingPresetKey = null;
let settingsOpen = false;
let durationOpen = false;
let laps = [];
let presetList = [];
let isMiniWindow = false;
let isShortWindow = false;
let isWideClock = false;

const $ = (sel) => document.querySelector(sel);
const clockCtrl = createClockController(() => prefs);

/**
 * 写入当前状态至 localStorage。
 */
function persist() {
  try {
    localStorage.setItem(TIMER_KEY, JSON.stringify(timer));
    localStorage.setItem(TOOLS_KEY, JSON.stringify({ mode, sound, stopwatch }));
    $('#statusBanner').hidden = true;
  } catch {
    $('#statusBannerText').textContent = '本地存储不可用，关闭后进度可能无法保留';
    $('#statusBanner').hidden = false;
  }
}

/**
 * 按需解锁 WebAudio 上下文。
 */
function unlockAudio() {
  if (!sound) return;
  try {
    audioCtx ??= new AudioContext();
    void audioCtx.resume().catch(() => {});
  } catch {
    // 保留视觉提示
  }
}

/**
 * 播放温和双声完成提示音。
 */
function playFinishChime() {
  if (!sound || audioCtx?.state !== 'running') return;
  try {
    const now = audioCtx.currentTime;
    for (const [offset, freq] of [
      [0, 660],
      [0.18, 880],
    ]) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.11, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.45);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.46);
    }
  } catch {
    // 忽略音频异常
  }
}

/**
 * 结算到期倒计时并记录完成轮数。
 */
function settle() {
  const finishedAt = timer.deadline;
  if (!settleTimer(timer, Date.now())) return;
  persist();
  void recordSession({ ...timer }, finishedAt);
  playFinishChime();
  $('#completionTip').textContent =
    timer.kind === 'rest' ? '休息结束，准备开启下一轮吧' : '本轮专注已完成，休息一下';
  $('#completionTip').hidden = false;
}

/**
 * 仅在文本变化时更新 DOM。
 */
function setText(el, val) {
  if (el && el.textContent !== val) el.textContent = val;
}

/**
 * 同步声音按钮与开关标签图标。
 */
function syncSoundIcons() {
  const btn = $('#soundBtn');
  btn.replaceChildren(createIcon(sound ? 'soundOn' : 'soundOff', 15));
  btn.classList.toggle('is-active', sound);
  btn.setAttribute('aria-pressed', String(sound));

  const pill = $('#soundTogglePill');
  pill.classList.toggle('is-on', sound);
  pill.setAttribute('aria-pressed', String(sound));
}

/**
 * 同步方案 B 时长触发按钮文案与预设列表高亮。
 */
function syncDurationUI() {
  const mins = Math.round(timer.duration / 60000);
  let matched = null;
  for (const btn of document.querySelectorAll('#presetsBar button')) {
    const active = Number(btn.dataset.minutes) === mins && btn.dataset.kind === timer.kind;
    btn.setAttribute('aria-pressed', String(active));
    if (active) matched = btn;
  }
  const tag =
    matched?.dataset.shortLabel || (timer.kind === 'rest' ? '休息' : matched ? '专注' : '自定义');
  setText($('#durationPickerText'), `${tag} · ${mins} 分钟`);
}

/**
 * 刷新顶栏、设置面板、极简角落控件及窗口断点状态。
 */
function syncChrome() {
  const shell = $('.desk-shell');
  const isMinimal = Boolean(prefs.hideHeader) || isMiniWindow;
  applyPreferencesToDom(prefs);
  shell.classList.toggle('is-mini-window', isMiniWindow);
  shell.classList.toggle('is-short-window', isShortWindow);
  shell.classList.toggle('is-minimal', isMinimal);
  shell.classList.toggle('is-wide-clock', isWideClock);
  shell.classList.toggle('is-settings-open', settingsOpen);

  for (const btn of document.querySelectorAll('[data-mode-btn]')) {
    const active = btn.dataset.modeBtn === mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const btn of document.querySelectorAll('[data-settings-mode]')) {
    btn.classList.toggle('is-active', btn.dataset.settingsMode === mode);
  }
  for (const btn of document.querySelectorAll('[data-clock-style]')) {
    btn.classList.toggle('is-active', btn.dataset.clockStyle === prefs.style);
  }
  for (const btn of document.querySelectorAll('[data-theme-choice]')) {
    btn.classList.toggle('is-active', btn.dataset.themeChoice === prefs.theme);
  }
  for (const pill of document.querySelectorAll('[data-pref]')) {
    const on = Boolean(prefs[pill.dataset.pref]);
    pill.classList.toggle('is-on', on);
    pill.setAttribute('aria-pressed', String(on));
  }
  for (const pane of document.querySelectorAll('[data-panel]')) {
    pane.hidden = pane.dataset.panel !== mode;
  }

  const nextMode = MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
  const cycleBtn = $('#miniModeCycleBtn');
  if (cycleBtn) cycleBtn.title = `当前：${MODE_NAMES[mode]}（点击切换至${MODE_NAMES[nextMode]}）`;

  $('#soundBtn').hidden = mode !== 'timer';
  syncSoundIcons();
  syncDurationUI();
}

/**
 * 渲染秒表计次条目列表。
 */
function renderLaps() {
  const card = $('#lapCard');
  const list = $('#lapList');
  card.hidden = laps.length === 0;
  list.replaceChildren();
  for (let i = laps.length - 1; i >= 0; i -= 1) {
    const row = document.createElement('div');
    row.className = 'lap-row';
    const label = document.createElement('span');
    label.textContent = `计次 ${i + 1}`;
    const val = document.createElement('strong');
    val.textContent = formatDuration(laps[i]);
    row.append(label, val);
    list.appendChild(row);
  }
}

/**
 * 切换倒计时运行或暂停。
 */
function toggleTimerRun() {
  unlockAudio();
  settle();
  pendingPresetKey = null;
  if (timer.deadline !== null) {
    timer.remaining = remainingAt(timer, Date.now());
    timer.deadline = null;
  } else {
    if (!timer.remaining) timer.remaining = timer.duration;
    timer.deadline = Date.now() + timer.remaining;
    $('#completionTip').hidden = true;
  }
  persist();
  renderTick();
}

/**
 * 切换秒表运行或暂停。
 */
function toggleStopwatchRun() {
  if (stopwatch.startedAt === null) {
    stopwatch.startedAt = Date.now();
  } else {
    stopwatch.elapsed = elapsedAt(stopwatch, Date.now());
    stopwatch.startedAt = null;
  }
  persist();
  renderTick();
}

/**
 * 每秒同步倒计时、秒表读数与顶栏状态指示点。
 */
function renderTick() {
  clearTimeout(refreshTickId);
  settle();

  const now = Date.now();
  const rem = remainingAt(timer, now);
  const timerStr = formatDuration(rem);
  const ratio = timer.duration > 0 ? Math.max(0, Math.min(100, (rem / timer.duration) * 100)) : 0;

  setText($('#timerDisplay'), timerStr);
  $('#timerProgressFill').style.width = `${ratio.toFixed(2)}%`;
  $('#timerProgressFill').classList.toggle('is-rest', timer.kind === 'rest');

  const timerRunning = timer.deadline !== null;
  const swRunning = stopwatch.startedAt !== null;
  const swElapsed = elapsedAt(stopwatch, now);
  const swStr = formatDuration(Math.floor(swElapsed / 1000) * 1000);

  const timerActionText = isMiniWindow
    ? timerRunning
      ? '暂停'
      : rem === 0
        ? '重来'
        : '开始'
    : timerRunning
      ? '暂停'
      : rem === 0
        ? '再来一次'
        : timer.kind === 'rest'
          ? '开始休息'
          : '开始专注';
  setText($('#timerToggleBtn'), timerActionText);

  $('#timerRunDot').hidden = !timerRunning || mode === 'timer';
  $('#swRunDot').hidden = !swRunning || mode === 'stopwatch';

  // 秒表更新
  setText($('#stopwatchDisplay'), swStr);
  setText($('#swToggleBtn'), swRunning ? '暂停' : swElapsed > 0 ? '继续' : '开始');
  $('#swLapBtn').disabled = !swRunning && swElapsed === 0;

  const today = new Date().toDateString();
  if (today !== recordDay) {
    recordDay = today;
    void renderRecords();
  }

  refreshTickId = setTimeout(renderTick, 1000 - (Date.now() % 1000) + 20);
}

/**
 * 切换工具模式并持久保存。
 */
function selectMode(nextMode) {
  mode = nextMode;
  setDurationOpen(false);
  persist();
  syncChrome();
  renderTick();
  if (mode === 'clock') clockCtrl.tick();
}

/**
 * 切换倒计时预设/自定义时长，运行期间防误触需再次确认。
 */
function applyDuration(minutes, kind = 'focus') {
  settle();
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) return;
  const normalizedMins = Math.round(minutes);
  const key = `${normalizedMins}:${kind}`;
  if (timer.deadline !== null && pendingPresetKey !== key) {
    pendingPresetKey = key;
    $('#statusBannerText').textContent = '计时进行中，再次点击该时长将重置当前轮次';
    $('#statusBanner').hidden = false;
    return;
  }
  pendingPresetKey = null;
  Object.assign(timer, {
    duration: normalizedMins * 60000,
    remaining: normalizedMins * 60000,
    deadline: null,
    kind,
  });
  $('#completionTip').hidden = true;
  $('#customMinutesInput').value = String(normalizedMins);
  setDurationOpen(false);
  persist();
  syncDurationUI();
  renderTick();
}

/**
 * 开关设置浮层（与时长浮层互斥）。
 */
function setSettingsOpen(open) {
  settingsOpen = Boolean(open);
  if (settingsOpen && durationOpen) setDurationOpen(false);
  $('#settingsPanel').hidden = !settingsOpen;
  $('#toggleMenuBtn').classList.toggle('is-active', settingsOpen);
  $('#toggleMenuBtn').setAttribute('aria-expanded', String(settingsOpen));
  $('#miniSettingsBtn').classList.toggle('is-active', settingsOpen);
  $('#miniSettingsBtn').setAttribute('aria-expanded', String(settingsOpen));
  syncChrome();
}

/**
 * 开关方案 B 时长选择轻浮层（与设置浮层互斥）。
 */
function setDurationOpen(open) {
  durationOpen = Boolean(open);
  if (durationOpen && settingsOpen) setSettingsOpen(false);
  $('#durationPopover').hidden = !durationOpen;
  $('#durationPickerBtn').setAttribute('aria-expanded', String(durationOpen));
  if (durationOpen) {
    $('#customMinutesInput').value = String(Math.round(timer.duration / 60000));
  }
}

/**
 * 加载本地时长预设渲染到浮层中。
 */
async function loadPresets() {
  const bar = $('#presetsBar');
  try {
    const res = await fetch('./presets.json');
    if (!res.ok) throw new Error();
    presetList = await res.json();
    bar.replaceChildren();
    for (const item of presetList) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-pill';
      btn.textContent = item.label;
      btn.dataset.shortLabel = item.shortLabel || (item.kind === 'rest' ? '休息' : '专注');
      btn.dataset.minutes = String(item.minutes);
      btn.dataset.kind = item.kind;
      btn.addEventListener('click', () => applyDuration(item.minutes, item.kind));
      bar.appendChild(btn);
    }
    syncDurationUI();
  } catch {
    $('#statusBannerText').textContent = '预设读取失败，请直接输入分钟数';
    $('#statusBanner').hidden = false;
  }
}

/**
 * 绑定所有界面交互事件。
 */
function bindEvents() {
  $('#brandIconSlot')?.replaceChildren(createIcon('clock', 13));
  $('#cycleThemeBtn').appendChild(createIcon('theme', 15));
  $('#toggleMenuBtn').appendChild(createIcon('sliders', 15));
  $('#miniModeCycleBtn').appendChild(createIcon('switchMode', 14));
  $('#miniSettingsBtn').appendChild(createIcon('sliders', 14));
  $('#durationPickerChevron').appendChild(createIcon('chevronDown', 12));

  $('#cycleThemeBtn').addEventListener('click', () => {
    const idx = THEME_ORDER.indexOf(prefs.theme);
    prefs.theme = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    savePreferences(prefs);
    syncChrome();
  });

  const toggleSound = () => {
    sound = !sound;
    unlockAudio();
    persist();
    syncSoundIcons();
  };
  $('#soundBtn').addEventListener('click', toggleSound);
  $('#soundTogglePill').addEventListener('click', toggleSound);

  const onSettingsToggle = (e) => {
    e.stopPropagation();
    setSettingsOpen(!settingsOpen);
  };
  $('#toggleMenuBtn').addEventListener('click', onSettingsToggle);
  $('#miniSettingsBtn').addEventListener('click', onSettingsToggle);
  $('#closeSettingsBtn').addEventListener('click', () => setSettingsOpen(false));
  $('#settingsPanel').addEventListener('click', (e) => e.stopPropagation());

  $('#miniModeCycleBtn').addEventListener('click', () => {
    const next = MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
    selectMode(next);
  });

  $('#durationPickerBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    setDurationOpen(!durationOpen);
  });
  $('#durationPopover').addEventListener('click', (e) => e.stopPropagation());

  document.addEventListener('click', (e) => {
    if (
      settingsOpen &&
      !e.target.closest('#settingsPanel') &&
      !e.target.closest('#toggleMenuBtn') &&
      !e.target.closest('#miniSettingsBtn')
    ) {
      setSettingsOpen(false);
    }
    if (
      durationOpen &&
      !e.target.closest('#durationPopover') &&
      !e.target.closest('#durationPickerBtn')
    ) {
      setDurationOpen(false);
    }
  });

  for (const btn of document.querySelectorAll('[data-mode-btn]')) {
    btn.addEventListener('click', () => selectMode(btn.dataset.modeBtn));
  }
  for (const btn of document.querySelectorAll('[data-settings-mode]')) {
    btn.addEventListener('click', () => selectMode(btn.dataset.settingsMode));
  }
  for (const btn of document.querySelectorAll('[data-clock-style]')) {
    btn.addEventListener('click', () => {
      prefs.style = btn.dataset.clockStyle;
      savePreferences(prefs);
      syncChrome();
      clockCtrl.tick();
    });
  }
  for (const btn of document.querySelectorAll('[data-theme-choice]')) {
    btn.addEventListener('click', () => {
      prefs.theme = btn.dataset.themeChoice;
      savePreferences(prefs);
      syncChrome();
    });
  }
  for (const pill of document.querySelectorAll('[data-pref]')) {
    pill.addEventListener('click', () => {
      const key = pill.dataset.pref;
      prefs[key] = !prefs[key];
      savePreferences(prefs);
      syncChrome();
      clockCtrl.tick();
    });
  }

  $('#timerToggleBtn').addEventListener('click', toggleTimerRun);
  $('#timerDisplay').addEventListener('click', () => {
    if (isMiniWindow) toggleTimerRun();
  });
  $('#timerResetBtn').addEventListener('click', () =>
    applyDuration(timer.duration / 60000, timer.kind),
  );
  $('#customDurationForm').addEventListener('submit', (e) => {
    e.preventDefault();
    applyDuration(Number($('#customMinutesInput').value), 'focus');
  });

  $('#swToggleBtn').addEventListener('click', toggleStopwatchRun);
  $('#stopwatchDisplay').addEventListener('click', () => {
    if (isMiniWindow) toggleStopwatchRun();
  });
  $('#swLapBtn').addEventListener('click', () => {
    const val = elapsedAt(stopwatch, Date.now());
    if (val > 0) {
      laps.push(val);
      renderLaps();
    }
  });
  $('#swResetBtn').addEventListener('click', () => {
    stopwatch.elapsed = 0;
    stopwatch.startedAt = null;
    laps = [];
    renderLaps();
    persist();
    renderTick();
  });
  $('#clearLapsBtn').addEventListener('click', () => {
    laps = [];
    renderLaps();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (settingsOpen) setSettingsOpen(false);
    else if (durationOpen) setDurationOpen(false);
  });
  document.addEventListener('visibilitychange', () => {
    renderTick();
    clockCtrl.tick();
  });
  window.addEventListener('pageshow', () => {
    renderTick();
    clockCtrl.tick();
  });
}

/**
 * 计算三档窗口断点及宽矮表盘横排开关。
 */
function resolveBreakpoints(width, height) {
  const mini = (width > 0 && width <= 240) || (height > 0 && height <= 120);
  const shortWin = !mini && height > 0 && height <= 185;
  const wideClock = width >= 200 && height > 0 && width >= height * 1.45;
  return { mini, shortWin, wideClock };
}

function init() {
  bindEvents();
  $('#customMinutesInput').value = String(Math.round(timer.duration / 60000));

  const updateWindowSize = (w, h) => {
    const { mini, shortWin, wideClock } = resolveBreakpoints(w, h);
    if (mini !== isMiniWindow || shortWin !== isShortWindow || wideClock !== isWideClock) {
      isMiniWindow = mini;
      isShortWindow = shortWin;
      isWideClock = wideClock;
      syncChrome();
      renderTick();
    }
  };

  const ro = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    updateWindowSize(rect?.width ?? window.innerWidth, rect?.height ?? window.innerHeight);
  });
  ro.observe($('.desk-shell'));
  const initBp = resolveBreakpoints(window.innerWidth, window.innerHeight);
  isMiniWindow = initBp.mini;
  isShortWindow = initBp.shortWin;
  isWideClock = initBp.wideClock;

  syncChrome();
  renderTick();
  void loadPresets();
  void renderRecords();

  window.addEventListener('beforeunload', () => {
    clearTimeout(refreshTickId);
    clockCtrl.destroy();
    ro.disconnect();
  });
}

init();
