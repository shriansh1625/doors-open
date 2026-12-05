'use strict';

const { defaults, limits, patterns, compare, queueAt } = DoorsModel;
const byId = (id) => document.getElementById(id);
const inputs = Object.keys(limits).map(byId);
const radios = [...document.querySelectorAll('[name="pattern"]')];
const modes = [...document.querySelectorAll('[name="view"]')];
const stepButtons = [...document.querySelectorAll('[data-step]')];
const stress = byId('stress');
const chart = byId('chart');
const context = chart.getContext('2d');
const tooltip = byId('tooltip');
const useStaffing = byId('apply-staffing');
const timeline = byId('timeline');
const colors = { a: '#b23c59', b: '#116b52' };
const fills = { a: '#bc3e5b27', b: '#10805d25' };
const storageKey = 'doors-open-v1';
const formatNumber = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let settings = readSettings();
let result;
let mode = 'queue';
let time = 0;
let playback = null;
let inspection = null;
let geometry;
let chartSize;
let queueSeries;

function validNumber(key, value) {
  const [min, max] = limits[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

function readSettings() {
  const saved = { ...defaults };
  try {
    const previous = JSON.parse(localStorage.getItem(storageKey));
    if (!previous) return saved;
    for (const key of Object.keys(limits)) {
      if (validNumber(key, previous[key])) saved[key] = previous[key];
    }
    if (Object.hasOwn(patterns, previous.pattern)) saved.pattern = previous.pattern;
    if (typeof previous.stress === 'boolean') saved.stress = previous.stress;
  } catch {
    // Private sessions can block access to browser storage.
  }
  return saved;
}

function syncInputs() {
  inputs.forEach((input) => { input.value = settings[input.id]; });
  radios.forEach((radio) => { radio.checked = radio.value === settings.pattern; });
  stress.checked = settings.stress;
}

function minutes(value) {
  if (value > 0 && value < 0.05) return '<0.1 min';
  return `${formatNumber.format(value)} min`;
}

function desks(count) {
  return `${count} ${count === 1 ? 'desk' : 'desks'}`;
}

function staffingCopy() {
  const { staffing, maxDesks, busyStaffing } = result;
  const target = minutes(settings.target);
  const buffer = settings.stress ? '' : busyStaffing
    ? `Busy-day estimate · ${desks(busyStaffing.desks)} to meet the same target`
    : `Busy-day estimate · More than ${maxDesks} desks needed`;
  if (!staffing) return {
    title: `More than ${maxDesks} desks needed`,
    detail: `Try spreading arrivals or shortening check-in to reach your ${target} wait target.`,
    buffer,
  };
  return {
    title: `Plan for ${desks(staffing.desks)}`,
    detail: `Fewest desks that meet your ${target} target. Estimated P90 wait is ${minutes(staffing.p90)}.`,
    buffer,
  };
}

function animateForecast(element) {
  if (reducedMotion.matches) return;
  element.getAnimations().forEach((animation) => animation.cancel());
  element.animate([{ opacity: 0.55, transform: 'translateY(3px)' }, { opacity: 1, transform: 'translateY(0)' }], {
    duration: 250,
    easing: 'cubic-bezier(.2,.72,.28,1)',
  });
}

function render(animate = true) {
  stopReplay();
  result = compare(settings);
  queueSeries = ['planA', 'planB'].map((key) => {
    const plan = result[key];
    const points = Array.from({ length: 121 }, (_, index) => {
      const minute = (index / 120) * result.duration;
      return [minute, queueAt(plan.queue, minute)];
    });
    // Keep the actual peak visible even when it falls between sampled points.
    if (plan.peak > 0) points.push([plan.peakTime, plan.peak]);
    return points.sort(([first], [second]) => first - second);
  });
  byId('pattern-note').textContent = patterns[settings.pattern].note;
  byId('scenario-caption').textContent = `${formatNumber.format(result.effective.guests)} guests · ${minutes(settings.window)} arrival window${settings.stress ? ' · Stress test' : ''}`;
  for (const [side, plan] of [['a', result.planA], ['b', result.planB]]) {
    byId(`wait-${side}`).textContent = minutes(plan.p90);
    byId(`queue-${side}`).textContent = formatNumber.format(plan.peak);
    byId(`peak-${side}`).textContent = plan.peak ? `at ${minutes(plan.peakTime)}` : '';
    byId(`clear-${side}`).textContent = minutes(plan.lastFinish);
  }
  const { title, detail, buffer } = staffingCopy();
  byId('staff-title').textContent = title;
  byId('staff-detail').textContent = detail;
  byId('staff-buffer').textContent = buffer;
  useStaffing.hidden = !result.staffing || result.staffing.desks === settings.desksB;
  const targetChip = byId('ticket-target');
  const onTarget = result.planB.p90 <= settings.target;
  byId('ticket-plan').textContent = `Plan B · ${desks(settings.desksB)}`;
  byId('ticket-wait').textContent = minutes(result.planB.p90);
  targetChip.textContent = `${onTarget ? 'Meets' : 'Above'} ${minutes(settings.target)} target`;
  targetChip.dataset.state = onTarget ? 'on' : 'over';
  stepButtons.forEach((button) => {
    const { input, step } = button.dataset;
    button.disabled = !validNumber(input, settings[input] + Number(step));
  });
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // The simulator remains usable when settings cannot be saved.
  }
  inspection = null;
  tooltip.hidden = true;
  timeline.max = result.duration;
  setTime(0);
  if (animate) {
    animateForecast(chart);
    animateForecast(byId('ticket-wait'));
  }
}

function axisStep(peak) {
  const rawStep = Math.max(peak, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rawStep));
  return ([1, 2, 2.5, 5, 10].find((step) => step * power >= rawStep) ?? 10) * power;
}

function resizeChart() {
  chartSize = chart.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  chart.width = Math.round(chartSize.width * ratio);
  chart.height = Math.round(chartSize.height * ratio);
  context?.setTransform(ratio, 0, 0, ratio, 0, 0);
  drawChart();
  if (inspection !== null) showTooltip();
}

function drawChart() {
  if (!context || !result || !chartSize) return;
  const { width, height } = chartSize;
  context.clearRect(0, 0, width, height);
  const queueView = mode === 'queue';
  const peak = queueView ? Math.max(result.planA.peak, result.planB.peak)
    : Math.max(...result.bins.flatMap(({ a, b }) => [a ?? 0, b ?? 0]));
  const step = queueView ? Math.max(1, Math.ceil(axisStep(peak))) : axisStep(peak);
  const range = queueView ? result.duration : settings.window;
  const axisLabel = (value) => `${formatNumber.format(value)}${queueView ? '' : 'm'}`;
  context.font = '11px Segoe UI, system-ui, sans-serif';
  const top = 10;
  const bottom = height - 19;
  const left = Math.max(31, Math.ceil(context.measureText(axisLabel(step * 4)).width) + 10);
  const right = width - 11;
  const x = (minute) => left + (minute / range) * (right - left);
  const y = (value) => bottom - (value / (step * 4)) * (bottom - top);
  geometry = { left, right, range, x };

  context.fillStyle = '#52635a';
  context.lineWidth = 1;
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const value = tick * step;
    const py = y(value);
    context.strokeStyle = tick === 0 ? '#9bac9f' : '#e2ebe1';
    context.beginPath();
    context.moveTo(left, py);
    context.lineTo(right, py);
    context.stroke();
    context.fillText(axisLabel(value), left - 7, py);
  }
  for (let tick = 0; tick <= 4; tick++) {
    const minute = tick * range / 4;
    context.textAlign = tick === 4 ? 'right' : 'center';
    context.fillText(formatNumber.format(minute), x(minute), bottom + 12);
  }

  if (!queueView && inspection !== null) {
    const bin = result.bins[inspection];
    context.fillStyle = '#e9f0e4';
    context.fillRect(x(bin.start), top, x(bin.end) - x(bin.start), bottom - top);
  }

  const series = queueView ? queueSeries : ['a', 'b'].map((side) => result.bins.map((bin) => [(bin.start + bin.end) / 2, bin[side]]));
  for (const [index, side] of ['a', 'b'].entries()) {
    const points = series[index];
    if (queueView) {
      context.beginPath();
      context.moveTo(left, bottom);
      for (const [minute, value] of points) context.lineTo(x(minute), y(value));
      context.lineTo(right, bottom);
      context.closePath();
      context.fillStyle = fills[side];
      context.fill();
    }

    context.beginPath();
    let connected = false;
    for (const [minute, value] of points) {
      if (value === null) {
        connected = false;
      } else if (connected) {
        context.lineTo(x(minute), y(value));
      } else {
        context.moveTo(x(minute), y(value));
        connected = true;
      }
    }
    context.strokeStyle = colors[side];
    context.lineWidth = 2.25;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    if (side === 'b') context.setLineDash([5, 4]);
    context.stroke();
    context.setLineDash([]);
    context.fillStyle = colors[side];
    if (!queueView) {
      points.forEach(([minute, value], bin) => {
        if (value === null) return;
        context.beginPath();
        context.arc(x(minute), y(value), bin === inspection ? 4 : 2.4, 0, Math.PI * 2);
        context.fill();
      });
    }
  }

  if (queueView) {
    const minute = inspection ?? time;
    const cursor = x(minute);
    context.beginPath();
    context.moveTo(cursor, top);
    context.lineTo(cursor, bottom);
    context.strokeStyle = '#537362';
    context.lineWidth = 1;
    context.stroke();
    for (const [index, plan] of [result.planA, result.planB].entries()) {
      context.beginPath();
      context.arc(cursor, y(queueAt(plan.queue, minute)), 3.7, 0, Math.PI * 2);
      context.fillStyle = index === 0 ? colors.a : colors.b;
      context.fill();
    }
  }
}

function showTooltip(announce = false) {
  tooltip.hidden = inspection === null;
  if (tooltip.hidden || !geometry) return;
  let heading;
  let lines;
  let center;
  if (mode === 'queue') {
    heading = inspection === 0 ? 'Doors open' : `${minutes(inspection)} elapsed`;
    lines = [result.planA, result.planB].map((plan, index) => `Plan ${index === 0 ? 'A' : 'B'} · ${queueAt(plan.queue, inspection)} waiting`);
    center = geometry.x(inspection);
  } else {
    const bin = result.bins[inspection];
    heading = `${formatNumber.format(bin.start)}–${formatNumber.format(bin.end)} min`;
    lines = bin.guests ? [`${bin.guests} ${bin.guests === 1 ? 'arrival' : 'arrivals'}`, `Plan A · ${minutes(bin.a)}`, `Plan B · ${minutes(bin.b)}`] : ['No arrivals'];
    center = geometry.x((bin.start + bin.end) / 2);
  }
  const label = document.createElement('strong');
  label.textContent = heading;
  tooltip.replaceChildren(label, ...lines.map((line) => {
    const item = document.createElement('span');
    item.textContent = line;
    return item;
  }));
  const preferredLeft = center < chartSize.width / 2 ? center + 9 : center - tooltip.offsetWidth - 9;
  tooltip.style.left = `${Math.max(0, Math.min(preferredLeft, chartSize.width - tooltip.offsetWidth))}px`;
  if (announce) byId('chart-live').textContent = [heading, ...lines].join('. ');
}

function inspect(value, announce = false) {
  inspection = value;
  drawChart();
  showTooltip(announce);
}

function inspectPointer(event, commit = false) {
  if (!geometry || (playback && !commit) || (event.pointerType === 'touch' && !commit)) return;
  const { left, right, range } = geometry;
  const position = event.clientX - chart.getBoundingClientRect().left;
  const fraction = Math.max(0, Math.min(1, (position - left) / (right - left)));
  if (mode === 'queue') {
    const pointedTime = Math.round(fraction * range * 10) / 10;
    if (commit) {
      stopReplay();
      setTime(pointedTime);
    }
    if (pointedTime !== inspection) inspect(pointedTime);
  } else {
    const index = Math.min(result.bins.length - 1, Math.floor(fraction * result.bins.length));
    if (index !== inspection) inspect(index);
  }
}

function setTime(nextTime) {
  time = Math.max(0, Math.min(result.duration, nextTime));
  timeline.value = time;
  const elapsed = time === 0 ? 'Doors open' : `${minutes(time)} elapsed`;
  const countA = queueAt(result.planA.queue, time);
  const countB = queueAt(result.planB.queue, time);
  byId('elapsed').textContent = elapsed;
  byId('replay-a').textContent = countA;
  byId('replay-b').textContent = countB;
  timeline.setAttribute('aria-valuetext', `${elapsed}. Plan A: ${countA} waiting. Plan B: ${countB} waiting.`);
  drawChart();
}

function stopReplay() {
  if (!playback) return;
  cancelAnimationFrame(playback.frame);
  playback = null;
  byId('play-text').textContent = 'Play rush';
  byId('play-icon').textContent = '▶';
}

function toggleReplay() {
  if (playback) {
    stopReplay();
    return;
  }
  inspect(null);
  if (time >= result.duration) setTime(0);
  const startTime = time;
  const interval = reducedMotion.matches ? 250 : 15;
  let started;
  let lastPaint = -Infinity;
  function tick(timestamp) {
    started ??= timestamp;
    const progress = startTime + ((timestamp - started) / 8200) * result.duration;
    if (timestamp - lastPaint >= interval || progress >= result.duration) {
      setTime(progress);
      lastPaint = timestamp;
    }
    if (time >= result.duration) stopReplay();
    else playback.frame = requestAnimationFrame(tick);
  }
  playback = { frame: requestAnimationFrame(tick) };
  byId('play-text').textContent = 'Pause';
  byId('play-icon').textContent = 'Ⅱ';
}

function changeMode(nextMode, animate = true) {
  stopReplay();
  mode = nextMode;
  const queueView = mode === 'queue';
  byId('replay').hidden = !queueView;
  byId('chart-measure').textContent = queueView ? 'Guests waiting' : '90th-percentile wait by arrival';
  chart.setAttribute('aria-label', queueView ? 'Queue size for Plan A and Plan B' : 'Wait time for Plan A and Plan B');
  inspect(null);
  if (animate) animateForecast(chart);
}

function downloadBrief() {
  const { planA, planB, effective } = result;
  const { title, detail, buffer } = staffingCopy();
  const lines = [
    'DOORS OPEN / CREW BRIEF', '',
    ...(settings.stress ? ['STRESS TEST / 20% more guests and 25% longer check-ins', ''] : []),
    `${formatNumber.format(effective.guests)} guests expected over ${minutes(settings.window)}.`,
    `${patterns[settings.pattern].name}. ${patterns[settings.pattern].note}`,
    `${formatNumber.format(effective.seconds)} seconds typical check-in time per guest. One volunteer per desk.`,
    `Target. At least 9 in 10 guests wait ${minutes(settings.target)} or less.`, '',
  ];
  for (const [label, plan] of [['A', planA], ['B', planB]]) {
    lines.push(`PLAN ${label} / ${desks(plan.desks).toUpperCase()}`,
      `90th-percentile wait: ${minutes(plan.p90)}`,
      `Peak queue: ${plan.peak} waiting${plan.peak > 0 ? ` at ${minutes(plan.peakTime)}` : ''}`,
      `Last check-in: ${minutes(plan.lastFinish)} after doors open`, '');
  }
  lines.push('STAFFING ESTIMATE', `${title}. ${detail}`);
  if (buffer) lines.push(buffer);
  lines.push('', 'Planning estimates use synthetic guest arrivals and variable check-in times.', '');
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'doors-open-crew-brief.txt';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  byId('download-status').textContent = 'Crew brief download started.';
}

for (const input of inputs) {
  input.addEventListener('input', () => {
    if (!validNumber(input.id, input.valueAsNumber)) return;
    settings[input.id] = input.valueAsNumber;
    render();
  });
  input.addEventListener('blur', () => { input.value = settings[input.id]; });
}
radios.forEach((radio) => radio.addEventListener('change', () => {
  settings.pattern = radio.value;
  render();
}));
modes.forEach((radio) => radio.addEventListener('change', () => changeMode(radio.value)));
stepButtons.forEach((button) => button.addEventListener('click', () => {
  const { input, step } = button.dataset;
  settings[input] += Number(step);
  byId(input).value = settings[input];
  render();
}));
stress.addEventListener('change', () => {
  settings.stress = stress.checked;
  render();
});
byId('reset').addEventListener('click', () => {
  settings = { ...defaults };
  syncInputs();
  render();
});
useStaffing.addEventListener('click', () => {
  settings.desksB = result.staffing.desks;
  byId('desksB').value = settings.desksB;
  byId('desksB').focus({ preventScroll: true });
  render();
});
byId('download').addEventListener('click', downloadBrief);
byId('play').addEventListener('click', toggleReplay);
timeline.addEventListener('input', () => {
  stopReplay();
  inspection = null;
  tooltip.hidden = true;
  setTime(timeline.valueAsNumber);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) stopReplay(); });
chart.addEventListener('pointermove', inspectPointer);
chart.addEventListener('click', (event) => inspectPointer(event, true));
chart.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') inspect(null); });
chart.addEventListener('blur', () => inspect(null));
chart.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    inspect(null);
    return;
  }
  const queueView = mode === 'queue';
  const current = queueView ? time : (inspection ?? -1);
  const last = queueView ? result.duration : result.bins.length - 1;
  const candidates = { ArrowLeft: Math.max(0, current - 1), ArrowRight: Math.min(last, current + 1), Home: 0, End: last };
  if (!Object.hasOwn(candidates, event.key)) return;
  event.preventDefault();
  const next = candidates[event.key];
  if (queueView) {
    stopReplay();
    setTime(next);
  }
  inspect(next, true);
});
new ResizeObserver(resizeChart).observe(chart);
syncInputs();
render(false);
changeMode(modes.find((radio) => radio.checked).value, false);
resizeChart();
