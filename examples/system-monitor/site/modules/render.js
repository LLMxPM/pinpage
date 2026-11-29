/**
 * 文件功能：负责系统监控小组件的增量 DOM 更新、按钮图标挂载、磁盘列表与配置芯片复用渲染。
 * 说明：
 * 1. 所有文本均通过 textContent 写入，绝不拼接 HTML。
 * 2. 紧凑窗口下自动收起二级页签，仅显示「概览」；标准窗口按选中页签单栏展示。
 * 3. 根据 `prefs.visible` 与 `prefs.hiddenDisks` 动态显隐模块、曲线、盘符与页签。
 */

import { createIcon } from './icons.js';
import {
  calcRatioPercent,
  classifyLoadLevel,
  filterVisibleDisks,
  formatBytes,
  formatClockTime,
  formatCompactBytePair,
  formatNetRate,
  formatPercent,
  formatPlatformLabel,
  formatUptime,
} from './model.js';

/**
 * 收集并缓存页面全部静态交互 DOM 节点引用。
 * 输出：集中化 DOM 引用对象。
 */
export function queryDomRefs() {
  return {
    shell: document.querySelector('.desk-shell'),
    brandIconSlot: document.getElementById('brandIconSlot'),
    statusDot: document.getElementById('statusDot'),
    demoBadge: document.getElementById('demoBadge'),
    pauseBtn: document.getElementById('pauseBtn'),
    cycleThemeBtn: document.getElementById('cycleThemeBtn'),
    toggleMenuBtn: document.getElementById('toggleMenuBtn'),

    settingsPanel: document.getElementById('settingsPanel'),
    restoreVisibleBtn: document.getElementById('restoreVisibleBtn'),
    visToggleBtns: Array.from(document.querySelectorAll('[data-vis]')),
    diskConfigSection: document.getElementById('diskConfigSection'),
    diskToggleList: document.getElementById('diskToggleList'),
    intervalSegBtns: Array.from(document.querySelectorAll('[data-interval]')),
    netUnitSegBtns: Array.from(document.querySelectorAll('[data-netunit]')),
    toggleAlertMenuBtn: document.getElementById('toggleAlertMenuBtn'),
    alertStateTag: document.getElementById('alertStateTag'),
    refreshNowBtn: document.getElementById('refreshNowBtn'),
    resetStatsMenuBtn: document.getElementById('resetStatsMenuBtn'),
    closeSettingsBtn: document.getElementById('closeSettingsBtn'),

    navStrip: document.getElementById('navStrip'),
    tabOverviewBtn: document.getElementById('tabOverviewBtn'),
    tabTrendsBtn: document.getElementById('tabTrendsBtn'),
    tabDisksBtn: document.getElementById('tabDisksBtn'),
    disksCountBadge: document.getElementById('disksCountBadge'),
    statusBanner: document.getElementById('statusBanner'),
    statusBannerText: document.getElementById('statusBannerText'),
    statusBannerAction: document.getElementById('statusBannerAction'),
    workspace: document.getElementById('workspace'),
    overviewPane: document.getElementById('overviewPane'),
    trendsPane: document.getElementById('trendsPane'),
    disksPane: document.getElementById('disksPane'),

    cpuIconSlot: document.getElementById('cpuIconSlot'),
    memIconSlot: document.getElementById('memIconSlot'),
    netIconSlot: document.getElementById('netIconSlot'),
    diskIconSlot: document.getElementById('diskIconSlot'),
    batteryIconSlot: document.getElementById('batteryIconSlot'),

    kpiGrid: document.getElementById('kpiGrid'),
    cpuCard: document.getElementById('cpuCard'),
    cpuCoresText: document.getElementById('cpuCoresText'),
    cpuValueText: document.getElementById('cpuValueText'),
    cpuPeakText: document.getElementById('cpuPeakText'),
    cpuBarFill: document.getElementById('cpuBarFill'),
    cpuSparkWrap: document.getElementById('cpuSparkWrap'),
    cpuMiniCanvas: document.getElementById('cpuMiniCanvas'),

    memCard: document.getElementById('memCard'),
    memAvailText: document.getElementById('memAvailText'),
    memValueText: document.getElementById('memValueText'),
    memDetailText: document.getElementById('memDetailText'),
    memBarFill: document.getElementById('memBarFill'),
    memSparkWrap: document.getElementById('memSparkWrap'),
    memMiniCanvas: document.getElementById('memMiniCanvas'),

    netCard: document.getElementById('netCard'),
    netPeakText: document.getElementById('netPeakText'),
    netRxText: document.getElementById('netRxText'),
    netTxText: document.getElementById('netTxText'),
    netSparkWrap: document.getElementById('netSparkWrap'),
    netMiniCanvas: document.getElementById('netMiniCanvas'),

    overviewDiskCard: document.getElementById('overviewDiskCard'),
    overviewDiskList: document.getElementById('overviewDiskList'),
    jumpDisksBtn: document.getElementById('jumpDisksBtn'),
    sysMetaBar: document.getElementById('sysMetaBar'),
    batteryText: document.getElementById('batteryText'),
    uptimeFreshText: document.getElementById('uptimeFreshText'),

    win30Btn: document.getElementById('win30Btn'),
    win60Btn: document.getElementById('win60Btn'),
    win120Btn: document.getElementById('win120Btn'),
    cpuTrendCard: document.getElementById('cpuTrendCard'),
    memTrendCard: document.getElementById('memTrendCard'),
    netTrendCard: document.getElementById('netTrendCard'),
    cpuTrendStats: document.getElementById('cpuTrendStats'),
    memTrendStats: document.getElementById('memTrendStats'),
    netTrendStats: document.getElementById('netTrendStats'),
    cpuTrendCanvas: document.getElementById('cpuTrendCanvas'),
    memTrendCanvas: document.getElementById('memTrendCanvas'),
    netTrendCanvas: document.getElementById('netTrendCanvas'),
    cpuTrendTip: document.getElementById('cpuTrendTip'),
    memTrendTip: document.getElementById('memTrendTip'),
    netTrendTip: document.getElementById('netTrendTip'),

    disksFreeTotalText: document.getElementById('disksFreeTotalText'),
    disksDetailList: document.getElementById('disksDetailList'),
    sysPlatformChip: document.getElementById('sysPlatformChip'),
    kvUptime: document.getElementById('kvUptime'),
    kvCores: document.getElementById('kvCores'),
    kvBattery: document.getElementById('kvBattery'),
    kvSampledAt: document.getElementById('kvSampledAt'),
  };
}

/**
 * 为工具栏按钮和卡片标题挂载静态线性 SVG 图标。
 * 输入：DOM 引用对象 `dom`。
 */
export function mountStaticIcons(dom) {
  dom.brandIconSlot?.replaceChildren(createIcon('pulse', 13));
  dom.cycleThemeBtn.replaceChildren(createIcon('theme', 15));
  dom.toggleMenuBtn.replaceChildren(createIcon('sliders', 15));

  dom.cpuIconSlot.replaceChildren(createIcon('cpu', 15));
  dom.memIconSlot.replaceChildren(createIcon('memory', 15));
  dom.netIconSlot.replaceChildren(createIcon('network', 15));
  dom.diskIconSlot.replaceChildren(createIcon('disk', 15));
  dom.batteryIconSlot.replaceChildren(createIcon('battery', 14));
}

/**
 * 创建并管理概览、详情及设置面板盘符芯片的 DOM 缓存。
 */
export function createDiskRenderer(dom) {
  let lastVisibleSig = '';
  let lastAllSig = '';
  let miniNodes = [];
  let detailNodes = [];
  let diskToggleBtns = [];
  let lastCharging = null;

  function buildMiniRow() {
    const row = document.createElement('div');
    row.className = 'disk-mini-row';

    const meta = document.createElement('div');
    meta.className = 'disk-mini-meta';
    const labelEl = document.createElement('span');
    labelEl.className = 'disk-label';
    const statEl = document.createElement('span');
    statEl.className = 'disk-stat-text';
    meta.append(labelEl, statEl);

    const track = document.createElement('div');
    track.className = 'progress-track';
    const fill = document.createElement('div');
    fill.className = 'progress-fill is-disk';
    track.appendChild(fill);

    row.append(meta, track);
    return { row, labelEl, statEl, fill };
  }

  function buildDetailCard() {
    const card = document.createElement('article');
    card.className = 'disk-detail-card';

    const top = document.createElement('div');
    top.className = 'disk-detail-top';
    const mountBadge = document.createElement('span');
    mountBadge.className = 'disk-mount-badge';
    mountBadge.appendChild(createIcon('disk', 14));
    const mountText = document.createElement('span');
    mountBadge.appendChild(mountText);

    const pctPill = document.createElement('span');
    pctPill.className = 'disk-pct-pill';
    top.append(mountBadge, pctPill);

    const track = document.createElement('div');
    track.className = 'progress-track';
    const fill = document.createElement('div');
    fill.className = 'progress-fill is-disk';
    track.appendChild(fill);

    const sub = document.createElement('div');
    sub.className = 'disk-detail-sub';
    const usedText = document.createElement('span');
    const freeText = document.createElement('span');
    sub.append(usedText, freeText);

    card.append(top, track, sub);
    return { card, mountText, pctPill, fill, usedText, freeText };
  }

  return {
    /**
     * 增量更新可见磁盘行以及设置面板的盘符勾选芯片。
     */
    renderDisks(allDisks, hiddenDisks, alertHighlight) {
      const fullList = Array.isArray(allDisks) ? allDisks : [];
      const visibleList = filterVisibleDisks(fullList, hiddenDisks);
      const hiddenSet = new Set(Array.isArray(hiddenDisks) ? hiddenDisks : []);

      // 1. 同步设置面板盘符开关芯片
      const allSig = fullList.map((d) => d.label).join('|');
      if (allSig !== lastAllSig) {
        lastAllSig = allSig;
        if (fullList.length === 0) {
          diskToggleBtns = [];
          const hint = document.createElement('span');
          hint.className = 'settings-hint';
          hint.textContent = '暂未检测到磁盘卷';
          dom.diskToggleList.replaceChildren(hint);
        } else {
          diskToggleBtns = fullList.map((d) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'toggle-pill';
            btn.dataset.diskLabel = d.label;
            btn.textContent = d.label;
            return btn;
          });
          dom.diskToggleList.replaceChildren(...diskToggleBtns);
        }
      }
      for (const btn of diskToggleBtns) {
        const isShown = !hiddenSet.has(btn.dataset.diskLabel);
        btn.classList.toggle('is-on', isShown);
        btn.setAttribute('aria-pressed', String(isShown));
      }

      // 2. 同步概览与详情磁盘列表
      dom.disksCountBadge.textContent = String(visibleList.length);
      const visibleSig = visibleList.map((d) => d.label).join('|');

      if (visibleSig !== lastVisibleSig) {
        lastVisibleSig = visibleSig;
        miniNodes = visibleList.slice(0, 3).map(() => buildMiniRow());
        detailNodes = visibleList.map(() => buildDetailCard());

        if (visibleList.length === 0) {
          const emptyMsg = fullList.length > 0 ? '已在设置中隐藏全部盘符' : '暂无可用磁盘信息';
          const emptyMini = document.createElement('span');
          emptyMini.className = 'subbar-meta';
          emptyMini.textContent = emptyMsg;
          dom.overviewDiskList.replaceChildren(emptyMini);

          const emptyDetail = document.createElement('span');
          emptyDetail.className = 'subbar-meta';
          emptyDetail.textContent = emptyMsg;
          dom.disksDetailList.replaceChildren(emptyDetail);
        } else {
          dom.overviewDiskList.replaceChildren(...miniNodes.map((n) => n.row));
          dom.disksDetailList.replaceChildren(...detailNodes.map((n) => n.card));
        }
      }

      let freeSum = 0;
      visibleList.forEach((disk, idx) => {
        const pct = calcRatioPercent(disk.usedBytes, disk.totalBytes);
        const free = Math.max(0, disk.totalBytes - disk.usedBytes);
        freeSum += free;
        const level = classifyLoadLevel(pct, alertHighlight);

        if (idx < miniNodes.length) {
          const m = miniNodes[idx];
          m.labelEl.textContent = disk.label;
          m.statEl.textContent = `可用 ${formatBytes(free)} / ${formatBytes(disk.totalBytes)} (${Math.round(pct)}%)`;
          m.fill.style.width = `${pct.toFixed(1)}%`;
          m.fill.className = `progress-fill ${level === 'normal' ? 'is-disk' : `is-${level}`}`;
        }

        const d = detailNodes[idx];
        if (d) {
          d.mountText.textContent = disk.label;
          d.pctPill.textContent = formatPercent(pct, 1);
          d.pctPill.className = `disk-pct-pill ${level === 'normal' ? '' : `is-${level}`}`.trim();
          d.fill.style.width = `${pct.toFixed(1)}%`;
          d.fill.className = `progress-fill ${level === 'normal' ? 'is-disk' : `is-${level}`}`;
          d.usedText.textContent = `已用 ${formatBytes(disk.usedBytes)} / ${formatBytes(disk.totalBytes)}`;
          d.freeText.textContent = `可用 ${formatBytes(free)}`;
        }
      });

      dom.disksFreeTotalText.textContent =
        visibleList.length > 0 ? `总可用 ${formatBytes(freeSum)}` : '总可用 --';
    },

    /**
     * 更新电池图标状态。
     */
    syncBatteryIcon(charging) {
      const next = Boolean(charging);
      if (next === lastCharging) return;
      lastCharging = next;
      dom.batteryIconSlot.replaceChildren(createIcon(next ? 'batteryCharging' : 'battery', 14));
    },
  };
}

/**
 * 同步界面布局模式、可见模块配置、设置面板状态与单栏页签显隐。
 */
export function renderChromeState(dom, state) {
  const { prefs, layoutMode, hostInfo, banner } = state;
  const vis = prefs.visible;

  dom.shell.dataset.theme = prefs.theme;
  dom.demoBadge.hidden = !(hostInfo && hostInfo.demoMode);

  // 暂停按钮图标与高亮态
  dom.pauseBtn.replaceChildren(createIcon(prefs.paused ? 'play' : 'pause', 15));
  dom.pauseBtn.classList.toggle('is-active', prefs.paused);
  dom.pauseBtn.setAttribute('aria-pressed', String(prefs.paused));
  dom.pauseBtn.title = prefs.paused ? '恢复实时采样 (Space)' : '暂停实时采样 (Space)';

  // 设置面板各项显隐状态同步
  for (const btn of dom.visToggleBtns) {
    const key = btn.dataset.vis;
    const isOn = Boolean(vis[key]);
    btn.classList.toggle('is-on', isOn);
    btn.setAttribute('aria-pressed', String(isOn));
  }
  dom.diskConfigSection.hidden = !vis.disks;

  for (const btn of dom.intervalSegBtns) {
    btn.classList.toggle('is-active', Number(btn.dataset.interval) === prefs.intervalMs);
  }
  for (const btn of dom.netUnitSegBtns) {
    btn.classList.toggle('is-active', btn.dataset.netunit === prefs.netUnit);
  }
  dom.toggleAlertMenuBtn.classList.toggle('is-on', prefs.alertHighlight);
  dom.toggleAlertMenuBtn.setAttribute('aria-pressed', String(prefs.alertHighlight));
  dom.alertStateTag.textContent = prefs.alertHighlight ? '开启' : '关闭';

  // 趋势时间窗分段按钮
  dom.win30Btn.classList.toggle('is-active', prefs.windowSecs === 30);
  dom.win60Btn.classList.toggle('is-active', prefs.windowSecs === 60);
  dom.win120Btn.classList.toggle('is-active', prefs.windowSecs === 120);

  // 核心模块显隐
  dom.cpuCard.hidden = !vis.cpu;
  dom.memCard.hidden = !vis.memory;
  dom.kpiGrid.hidden = !vis.cpu && !vis.memory;
  dom.kpiGrid.classList.toggle('is-single', (vis.cpu ? 1 : 0) + (vis.memory ? 1 : 0) === 1);

  dom.cpuSparkWrap.hidden = !vis.sparklines;
  dom.memSparkWrap.hidden = !vis.sparklines;
  dom.netSparkWrap.hidden = !vis.sparklines;

  dom.netCard.hidden = !vis.network;
  dom.overviewDiskCard.hidden = !vis.disks;
  dom.sysMetaBar.hidden = !vis.power;

  const hasTrends = vis.cpu || vis.memory || vis.network;
  const hasDiskTab = vis.disks;
  dom.cpuTrendCard.hidden = !vis.cpu;
  dom.memTrendCard.hidden = !vis.memory;
  dom.netTrendCard.hidden = !vis.network;
  dom.tabTrendsBtn.hidden = !hasTrends;
  dom.tabDisksBtn.hidden = !hasDiskTab;

  if (
    (prefs.activeTab === 'trends' && !hasTrends) ||
    (prefs.activeTab === 'disks' && !hasDiskTab)
  ) {
    prefs.activeTab = 'overview';
  }

  // 紧凑、极矮与极简迷你窗口强制只展示概览；否则按选中页签单栏展示
  dom.shell.classList.toggle('is-compact', layoutMode.isCompact);
  dom.shell.classList.toggle('is-ultra-narrow', layoutMode.isUltraNarrow);
  dom.shell.classList.toggle('is-short-window', layoutMode.isShortWindow);
  dom.shell.classList.toggle('is-micro', Boolean(layoutMode.isMicro));

  if (layoutMode.isCompact || layoutMode.isShortWindow || layoutMode.isMicro) {
    dom.navStrip.hidden = true;
    dom.overviewPane.hidden = false;
    dom.trendsPane.hidden = true;
    dom.disksPane.hidden = true;
  } else {
    dom.navStrip.hidden = !hasTrends && !hasDiskTab;
    const showOverview = prefs.activeTab === 'overview';
    const showTrends = prefs.activeTab === 'trends' && hasTrends;
    const showDisks = prefs.activeTab === 'disks' && hasDiskTab;
    dom.overviewPane.hidden = !showOverview;
    dom.trendsPane.hidden = !showTrends;
    dom.disksPane.hidden = !showDisks;
  }

  for (const btn of [dom.tabOverviewBtn, dom.tabTrendsBtn, dom.tabDisksBtn]) {
    const active = btn.dataset.tab === prefs.activeTab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }

  // 状态横幅与顶栏指示点
  dom.statusDot.classList.remove('is-paused', 'is-waiting', 'is-error');
  if (banner && banner.visible) {
    dom.statusBanner.hidden = false;
    dom.statusBanner.className = `status-banner ${banner.tone ? `is-${banner.tone}` : ''}`.trim();
    dom.statusBannerText.textContent = banner.text;
    if (banner.actionLabel) {
      dom.statusBannerAction.hidden = false;
      dom.statusBannerAction.textContent = banner.actionLabel;
    } else {
      dom.statusBannerAction.hidden = true;
    }
    if (banner.tone === 'error') {
      dom.statusDot.classList.add('is-error');
    } else if (prefs.paused) {
      dom.statusDot.classList.add('is-paused');
    } else {
      dom.statusDot.classList.add('is-waiting');
    }
  } else {
    dom.statusBanner.hidden = true;
    if (prefs.paused) {
      dom.statusDot.classList.add('is-paused');
    }
  }
}

/**
 * 将最新系统采样快照与统一窗口统计摘要增量写入页面文本和进度条。
 */
export function renderMetricsSnapshot(dom, diskRenderer, state) {
  const { snapshot, summary, prefs, hostInfo } = state;
  if (!snapshot) return;

  const cpuPct = snapshot.cpu.usagePercent;
  const cpuLevel = classifyLoadLevel(cpuPct, prefs.alertHighlight);
  dom.cpuCard.className = `metric-card ${cpuLevel === 'normal' ? '' : `is-${cpuLevel}`}`.trim();
  dom.cpuCoresText.textContent = snapshot.cpu.cores > 0 ? `${snapshot.cpu.cores} 核` : '-- 核';
  dom.cpuValueText.textContent = formatPercent(cpuPct, 1);
  dom.cpuPeakText.textContent = `峰值 ${formatPercent(summary.windowPeakCpu, 0)}`;
  dom.cpuBarFill.style.width = `${cpuPct.toFixed(1)}%`;
  dom.cpuBarFill.className = `progress-fill ${cpuLevel === 'normal' ? 'is-cpu' : `is-${cpuLevel}`}`;

  const memPct = calcRatioPercent(snapshot.memory.usedBytes, snapshot.memory.totalBytes);
  const memAvail = Math.max(0, snapshot.memory.totalBytes - snapshot.memory.usedBytes);
  const memLevel = classifyLoadLevel(memPct, prefs.alertHighlight);
  dom.memCard.className = `metric-card ${memLevel === 'normal' ? '' : `is-${memLevel}`}`.trim();
  dom.memAvailText.textContent = `可用 ${formatBytes(memAvail)}`;
  dom.memValueText.textContent = formatPercent(memPct, 1);
  dom.memDetailText.textContent = formatCompactBytePair(
    snapshot.memory.usedBytes,
    snapshot.memory.totalBytes,
  );
  dom.memBarFill.style.width = `${memPct.toFixed(1)}%`;
  dom.memBarFill.className = `progress-fill ${memLevel === 'normal' ? 'is-mem' : `is-${memLevel}`}`;

  dom.netRxText.textContent = formatNetRate(snapshot.network.rxBytesPerSec, prefs.netUnit);
  dom.netTxText.textContent = formatNetRate(snapshot.network.txBytesPerSec, prefs.netUnit);
  dom.netPeakText.textContent = `${prefs.windowSecs}s峰值 ↓${formatNetRate(summary.windowPeakRx, prefs.netUnit)} · ↑${formatNetRate(summary.windowPeakTx, prefs.netUnit)}`;

  diskRenderer.renderDisks(snapshot.disks, prefs.hiddenDisks, prefs.alertHighlight);

  const uptimeStr = formatUptime(snapshot.uptimeSecs);

  if (snapshot.battery) {
    diskRenderer.syncBatteryIcon(snapshot.battery.charging);
    const chargeText = snapshot.battery.charging ? '充电中' : '使用电池';
    const batStr = `${Math.round(snapshot.battery.percent)}% · ${chargeText}`;
    dom.batteryText.textContent = `电量 ${batStr}`;
    dom.kvBattery.textContent = batStr;
  } else {
    diskRenderer.syncBatteryIcon(false);
    dom.batteryText.textContent = '外接电源';
    dom.kvBattery.textContent = '外接电源 / 台式';
  }

  dom.uptimeFreshText.textContent = prefs.paused
    ? `已暂停 · 运行 ${uptimeStr}`
    : `运行 ${uptimeStr}`;

  // 趋势图摘要读数
  dom.cpuTrendStats.textContent = `当前 ${formatPercent(cpuPct, 1)} · 均值 ${formatPercent(summary.avgCpu, 1)} · 峰值 ${formatPercent(summary.windowPeakCpu, 1)}`;
  dom.memTrendStats.textContent = `当前 ${formatPercent(memPct, 1)} · 均值 ${formatPercent(summary.avgMem, 1)} · 峰值 ${formatPercent(summary.windowPeakMem, 1)}`;
  dom.netTrendStats.textContent = `峰值 ↓${formatNetRate(summary.windowPeakRx, prefs.netUnit)} · ↑${formatNetRate(summary.windowPeakTx, prefs.netUnit)}`;

  // 详情卡片 KV
  dom.sysPlatformChip.textContent = formatPlatformLabel(
    hostInfo && hostInfo.platform,
    Boolean(hostInfo && hostInfo.demoMode),
  );
  dom.kvUptime.textContent = uptimeStr;
  dom.kvCores.textContent = snapshot.cpu.cores > 0 ? `${snapshot.cpu.cores} 逻辑核` : '--';
  dom.kvSampledAt.textContent = formatClockTime(snapshot.sampledAt);
}
