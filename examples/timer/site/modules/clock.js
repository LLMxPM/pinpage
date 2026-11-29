/**
 * 文件功能：驱动「简约数字 / 机械翻页 / 经典表盘」三种时钟视图按实际时间低功耗更新。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const DATE_FMT = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });
const FULL_DATE_FMT = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});
const WEEKDAY_FMT = new Intl.DateTimeFormat('zh-CN', { weekday: 'long' });

/**
 * 构建静态表盘 60 格刻度线。
 */
function initDialTicks() {
  const ticks = document.querySelector('#dialTicks');
  if (!ticks || ticks.childElementCount > 0) return;
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < 60; i += 1) {
    const line = document.createElementNS(SVG_NS, 'line');
    const major = i % 5 === 0;
    line.setAttribute('x1', '120');
    line.setAttribute('y1', major ? '14' : '16');
    line.setAttribute('x2', '120');
    line.setAttribute('y2', major ? '23' : '20');
    line.setAttribute('transform', `rotate(${i * 6} 120 120)`);
    line.setAttribute('class', `dial-tick${major ? ' is-major' : ''}`);
    fragment.appendChild(line);
  }
  ticks.appendChild(fragment);
}

/**
 * 仅在文本变化时写入 DOM。
 */
function setText(el, value) {
  if (el && el.textContent !== value) el.textContent = value;
}

/**
 * 仅在角度变化时更新 SVG transform。
 */
function setAngle(el, angle) {
  if (!el) return;
  const next = `rotate(${angle} 120 120)`;
  if (el.getAttribute('transform') !== next) el.setAttribute('transform', next);
}

/**
 * 创建并启动时钟控制器。
 */
export function createClockController(getPrefs) {
  let timerId = null;

  const nodes = {
    accessible: document.querySelector('#clockAccessible'),
    date: document.querySelector('#clockDate'),
    weekday: document.querySelector('#clockWeekday'),
    period: document.querySelector('#clockPeriod'),
    periodDigital: document.querySelector('#clockPeriodDigital'),
    analogSideTime: document.querySelector('#analogSideTime'),
    digitalHour: document.querySelector('#digitalHour'),
    digitalMinute: document.querySelector('#digitalMinute'),
    digitalSecond: document.querySelector('#digitalSecond'),
    flipHour: document.querySelector('#flipHour'),
    flipMinute: document.querySelector('#flipMinute'),
    flipSecond: document.querySelector('#flipSecond'),
    hourHand: document.querySelector('#hourHand'),
    minuteHand: document.querySelector('#minuteHand'),
    secondHand: document.querySelector('#secondHand'),
  };

  /**
   * 对齐系统时间更新所有时钟视图，并按是否显示秒数调度下一次刷新。
   */
  function tick() {
    clearTimeout(timerId);
    const prefs = getPrefs();
    const now = new Date();
    const hour = now.getHours();
    const minute = now.getMinutes();
    const second = now.getSeconds();

    const hStr = String(prefs.hour12 ? hour % 12 || 12 : hour).padStart(2, '0');
    const mStr = String(minute).padStart(2, '0');
    const sStr = String(second).padStart(2, '0');
    const periodText = hour < 12 ? '上午' : '下午';

    const timeLine = `${hStr}:${mStr}${prefs.seconds ? `:${sStr}` : ''}`;

    if (prefs.style === 'analog') {
      setAngle(
        nodes.hourHand,
        (hour % 12) * 30 + minute * 0.5 + (prefs.seconds ? second / 120 : 0),
      );
      setAngle(nodes.minuteHand, minute * 6 + (prefs.seconds ? second * 0.1 : 0));
      if (prefs.seconds) setAngle(nodes.secondHand, second * 6);
      setText(nodes.analogSideTime, timeLine);
    } else {
      setText(nodes.digitalHour, hStr);
      setText(nodes.digitalMinute, mStr);
      setText(nodes.flipHour, hStr);
      setText(nodes.flipMinute, mStr);
      if (prefs.seconds) {
        setText(nodes.digitalSecond, sStr);
        setText(nodes.flipSecond, sStr);
      }
    }

    setText(nodes.date, DATE_FMT.format(now));
    setText(nodes.weekday, WEEKDAY_FMT.format(now));
    if (nodes.period) nodes.period.hidden = !prefs.hour12;
    if (nodes.periodDigital) nodes.periodDigital.hidden = !prefs.hour12;
    setText(nodes.period, periodText);
    setText(nodes.periodDigital, periodText);

    setText(
      nodes.accessible,
      `${FULL_DATE_FMT.format(now)} ${WEEKDAY_FMT.format(now)} ${prefs.hour12 ? `${periodText} ` : ''}${timeLine}`,
    );

    const interval = prefs.seconds ? 1000 : 60000;
    timerId = setTimeout(tick, interval - (Date.now() % interval) + 20);
  }

  function destroy() {
    clearTimeout(timerId);
  }

  initDialTicks();
  tick();
  return { tick, destroy };
}
