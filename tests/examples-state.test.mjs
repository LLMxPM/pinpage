// 功能：验证内置示例的时间计算、随手便签流转、系统监控格式化/采样与天气/行情清洗逻辑。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  restoreTimer,
  remainingAt,
  settleTimer,
  elapsedAt,
  restoreStopwatch,
  formatDuration,
} from '../examples/timer/site/modules/time-state.js';
import {
  createDefaultState,
  extractDraftSlice,
  splitNonEmptyLines,
  convertSliceToTodos,
  archiveSliceToNewNote,
  getVisibleTodos,
  getVisibleNotes,
} from '../examples/notes/site/modules/model.js';
import {
  formatBytes,
  formatNetRate,
  formatSampleAge,
  classifyLoadLevel,
  filterVisibleDisks,
  createHistoryTracker,
} from '../examples/system-monitor/site/modules/model.js';
import {
  beijingDateParts,
  parseTencentCityList,
  parseTencentWeather,
} from '../examples/weather/site/modules/provider.js';
import { visibleSymbols } from '../examples/stocks/site/modules/list-model.js';

test('旧计时状态保留截止时间，休眠到期只结算一次且保留休息类型', () => {
  const old = { duration: 300000, remaining: 300000, deadline: 123456789 };
  assert.deepEqual(restoreTimer(old), { ...old, kind: 'focus' });
  const rest = restoreTimer({ ...old, kind: 'rest' });
  assert.equal(remainingAt(rest, old.deadline - 1000), 1000);
  assert.equal(settleTimer(rest, old.deadline - 1), false);
  assert.equal(settleTimer(rest, old.deadline + 3600000), true);
  assert.equal(rest.kind, 'rest');
  assert.equal(rest.remaining, 0);
  assert.equal(settleTimer(rest, old.deadline + 7200000), false);
});

test('损坏计时输入回退，秒表跨重载补算且时间回拨不会变成负数', () => {
  for (const raw of [
    null,
    {},
    { duration: -1 },
    { duration: 86400001 },
    { duration: 1000, remaining: 1001, deadline: null },
  ])
    assert.equal(restoreTimer(raw).duration, 1500000);
  assert.equal(elapsedAt({ elapsed: 2000, startedAt: 10000 }, 15000), 7000);
  assert.equal(elapsedAt({ elapsed: 2000, startedAt: 10000 }, 9000), 2000);
  assert.deepEqual(restoreStopwatch({ elapsed: -1, startedAt: Infinity }), {
    elapsed: 0,
    startedAt: null,
  });
  assert.equal(formatDuration(3600000), '1:00:00');
  assert.equal(formatDuration(1), '00:01');
});

test('随手便签提取选区与光标行，转待办与归便签后清理原草稿并按规则排序', () => {
  assert.deepEqual(splitNonEmptyLines('- 第一项\n2. 第二项\n[ ] 第三项\n  '), [
    '第一项',
    '第二项',
    '第三项',
  ]);
  const text = '第一行\n- 第二行\n第三行';
  const lineSlice = extractDraftSlice(text, 7, 7);
  assert.equal(lineSlice.text, '- 第二行');
  assert.equal(lineSlice.isLineFallback, true);

  const state = createDefaultState();
  state.draft.text = '- 买牛奶\n- 回邮件\n保留备注';
  const slice = extractDraftSlice(state.draft.text, 0, 11);
  const added = convertSliceToTodos(state, slice);
  assert.equal(added, 2);
  assert.equal(state.draft.text, '保留备注');
  assert.equal(state.activeTab, 'todo');

  const noteSlice = extractDraftSlice(state.draft.text, 0, 4);
  const createdNote = archiveSliceToNewNote(state, noteSlice, '');
  assert.equal(createdNote.title, '保留备注');
  assert.equal(state.draft.text, '');
  assert.equal(state.activeTab, 'notes');
  assert.equal(getVisibleTodos(state, '牛奶').length, 1);
  assert.equal(getVisibleNotes(state, '保留')[0].id, createdNote.id);
});

test('系统监控格式化、负载分级、盘符过滤与历史采样窗口汇总保持一致', () => {
  assert.equal(formatBytes(-1), '--');
  assert.equal(formatBytes(2 * 1024 ** 3), '2.0 GB');
  assert.equal(formatNetRate(1024 * 1024, 'bytes'), '1.00 MB/s');
  assert.equal(formatNetRate(125000, 'bits'), '1.0 Mbps');
  assert.equal(formatSampleAge(10000, 11000, false), '实时 · 刚刚');
  assert.equal(formatSampleAge(10000, 20000, false), '10 秒前');
  assert.equal(formatSampleAge(10000, 11000, true), '已暂停');
  assert.equal(classifyLoadLevel(95, true), 'danger');
  assert.equal(classifyLoadLevel(95, false), 'normal');
  assert.equal(filterVisibleDisks([{ label: 'C:' }, { label: 'D:' }], ['D:']).length, 1);

  const tracker = createHistoryTracker(10);
  tracker.push({
    sampledAt: 10000,
    cpu: { usagePercent: 20 },
    memory: { usedBytes: 4, totalBytes: 8 },
    network: { rxBytesPerSec: 100, txBytesPerSec: 50 },
  });
  tracker.push({
    sampledAt: 12000,
    cpu: { usagePercent: 60 },
    memory: { usedBytes: 6, totalBytes: 8 },
    network: { rxBytesPerSec: 300, txBytesPerSec: 150 },
  });
  const summary = tracker.getSummary(30, 12000);
  assert.equal(summary.count, 2);
  assert.equal(summary.avgCpu, 40);
  assert.equal(summary.windowPeakCpu, 60);
  assert.equal(summary.windowPeakRx, 300);
});

test('桌面天气日期拆解、城市字典去重与报文清洗过滤过期预报并对齐当前整点', () => {
  const now = Date.parse('2026-11-29T10:15:00+08:00');
  const bj = beijingDateParts(now);
  assert.deepEqual(bj, {
    dateDash: '2026-11-29',
    dateCompact: '20261129',
    ymdhCompact: '2026112910',
    hm: '10:15',
  });

  const cities = parseTencentCityList({
    status: 200,
    data: {
      1: '安徽,合肥',
      2: '安徽,合肥',
      3: '浙江,杭州,余杭',
      4: '无效条目',
    },
  });
  assert.equal(cities.length, 2);
  assert.equal(cities[1].county, '余杭');

  const parsed = parseTencentWeather(
    {
      status: 200,
      data: {
        observe: {
          degree: '16',
          weather_short: '多云',
          weather_code: '01',
          humidity: '58',
          wind_direction_name: '东北风',
          wind_power: '2',
          update_time: '202611291010',
        },
        rise: {
          0: { time: '20261129', sunrise: '06:40', sunset: '17:10' },
        },
        forecast_1h: {
          0: { update_time: '202611290900', degree: '12', weather_short: '阴', weather_code: '02' },
          1: { update_time: '202611291000', degree: '15', weather_short: '阴', weather_code: '02' },
          2: { update_time: '202611291100', degree: '18', weather_short: '晴', weather_code: '00' },
        },
        forecast_24h: {
          0: { time: '2026-11-28', min_degree: '8', max_degree: '14' },
          1: { time: '2026-11-29', min_degree: '10', max_degree: '19', day_weather_short: '晴' },
        },
        air: { aqi: '42', aqi_name: '优', pm25: '21' },
      },
    },
    { id: 'anhui-hefei', province: '安徽', city: '合肥', label: '合肥' },
    now,
  );
  assert.equal(parsed.observe.degree, 16);
  assert.equal(parsed.hourly.length, 2);
  assert.equal(parsed.hourly[0].degree, 16);
  assert.equal(parsed.daily.length, 1);
  assert.equal(parsed.daily[0].date, '2026-11-29');
  assert.equal(parsed.air.aqi, 42);
});

test('行情过滤按缓存名称和代码，涨幅排序将缺失价放后且不改变自选原序', () => {
  const state = {
    symbols: ['sh000001', 'sz000001', 'sh600519'],
    quotes: [
      { symbol: 'sh000001', name: '上证指数', price: 3000, percent: 1 },
      { symbol: 'sz000001', name: '平安银行', price: 10, percent: 2 },
      { symbol: 'sh600519', name: '贵州茅台', price: null, percent: 99 },
    ],
    sort: 'percent',
  };
  assert.deepEqual(visibleSymbols(state), ['sz000001', 'sh000001', 'sh600519']);
  assert.deepEqual(state.symbols, ['sh000001', 'sz000001', 'sh600519']);
  assert.deepEqual(visibleSymbols({ ...state, filter: '平安' }), ['sz000001']);
  assert.deepEqual(visibleSymbols({ ...state, filter: 'SH000001' }), ['sh000001']);
});
