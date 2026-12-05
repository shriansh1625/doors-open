'use strict';

const { defaults, limits, patterns, compare, queueAt } = DoorsModel;
const byId = (id) => document.getElementById(id);
const inputs = Object.keys(limits).map(byId);
const radios = [...document.querySelectorAll('[name="pattern"]')];
const modes = [...document.querySelectorAll('[name="view"]')];
const stepButtons = [...document.querySelectorAll('[data-step]')];
const presetButtons = [...document.querySelectorAll('[data-scenario]')];
const stress = byId('stress');
const surge = byId('surge');
const arrivalDesigner = byId('arrival-designer');
const shareDialog = byId('share-dialog');
const chart = byId('chart');
const context = chart.getContext('2d');
const playhead = byId('playhead');
const playheadContext = playhead.getContext('2d');
const replayPanel = byId('replay');
const tooltip = byId('tooltip');
const useStaffing = byId('apply-staffing');
const timeline = byId('timeline');
const colors = { a: '#ff947d', b: '#80ebcd' };
const fills = { a: ['#ff8c7660', '#f2685716'], b: ['#80ebcd4f', '#72debc12'] };
const presets = {
  meetup: { ...defaults },
  conference: { ...defaults, guests: 480, window: 40, seconds: 28, desksA: 4, desksB: 7, surge: true, surgeStart: 2, surgeLength: 12 },
  workshop: { ...defaults, pattern: 'late', guests: 75, window: 25, seconds: 30, target: 3, desksA: 1, desksB: 2 },
};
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
let arrivalFrame = 0;
let plotVisible = false;
let outgoingChart = null;
let pointerFrame = 0;
let latestPointer;
const weightControls = defaults.weights.map((weight, index) => {
  const column = document.createElement('label');
  column.className = 'curve-control';
  const share = document.createElement('span');
  share.className = 'curve-share';
  const input = document.createElement('input');
  input.type = 'range';
  input.min = 0;
  input.max = 10;
  input.value = weight;
  const caption = document.createElement('span');
  caption.className = 'curve-caption';
  column.append(share, input, caption);
  byId('arrival-weights').append(column);
  input.addEventListener('input', () => {
    const weights = [...settings.weights];
    weights[index] = input.valueAsNumber;
    if (weights.every((value) => value === 0)) weights[index] = 1;
    settings.weights = weights;
    updateDesigner();
    if (!arrivalFrame) arrivalFrame = requestAnimationFrame(() => {
      arrivalFrame = 0;
      render(false);
    });
  });
  return { input, share, caption };
});

function validNumber(key, value) {
  const [min, max] = limits[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

function normalizeSettings(previous) {
  const saved = { ...defaults };
  if (!previous || typeof previous !== 'object') return saved;
  for (const key of Object.keys(limits)) {
    if (validNumber(key, previous[key])) saved[key] = previous[key];
  }
  if (Object.hasOwn(patterns, previous.pattern)) saved.pattern = previous.pattern;
  for (const key of ['stress', 'surge']) {
    if (typeof previous[key] === 'boolean') saved[key] = previous[key];
  }
  if (Array.isArray(previous.weights) && previous.weights.length === defaults.weights.length
    && previous.weights.every((value) => Number.isInteger(value) && value >= 0 && value <= 10)
    && previous.weights.some((value) => value > 0)) saved.weights = previous.weights;
  return saved;
}

function readSettings() {
  const shared = new URLSearchParams(location.hash.slice(1)).get('scenario');
  if (shared && shared.length < 1000) {
    try {
      const entry = JSON.parse(shared);
      if (entry?.version === 1) return normalizeSettings(entry.settings);
    } catch {
      // Corrupt or incompatible links fall back to the last local scenario.
    }
  }
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(storageKey)));
  } catch {
    return { ...defaults };
  }
}

function syncInputs() {
  inputs.forEach((input) => { input.value = settings[input.id]; });
  radios.forEach((radio) => { radio.checked = radio.value === settings.pattern; });
  stress.checked = settings.stress;
  surge.checked = settings.surge;
}

function updateDesigner() {
  arrivalDesigner.hidden = settings.pattern !== 'custom';
  if (arrivalDesigner.hidden) return;
  const total = settings.weights.reduce((sum, weight) => sum + weight, 0);
  const block = settings.window / settings.weights.length;
  const exactShares = settings.weights.map((weight) => weight * 100 / total);
  const wholeShares = exactShares.map(Math.floor);
  const unassigned = 100 - wholeShares.reduce((sum, value) => sum + value, 0);
  exactShares.map((share, index) => ({ index, remainder: share - wholeShares[index] }))
    .sort((a, b) => b.remainder - a.remainder).slice(0, unassigned)
    .forEach(({ index }) => { wholeShares[index]++; });
  weightControls.forEach(({ input, share, caption }, index) => {
    const percent = wholeShares[index];
    const from = formatNumber.format(index * block);
    const until = formatNumber.format((index + 1) * block);
    input.value = settings.weights[index];
    input.setAttribute('aria-label', `Arrivals from minute ${from} to ${until}`);
    input.setAttribute('aria-valuetext', `${percent}% of guests`);
    share.textContent = `${percent}%`;
    caption.textContent = from;
  });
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
    detail: `Fewest permanent desks that meet your ${target} target. Estimated P90 wait is ${minutes(staffing.p90)}.`,
    buffer,
  };
}

function updateHighlights(animate) {
  const { planA, planB, staffing, maxDesks } = result;
  const waitDifference = planA.p90 - planB.p90;
  const queueDifference = planA.peak - planB.peak;
  byId('highlight-wait-label').textContent = waitDifference >= 0 ? 'Wait time saved' : 'Extra wait in Plan B';
  setAnimatedText('highlight-wait', minutes(Math.abs(waitDifference)), animate);
  byId('highlight-wait-detail').textContent = 'Plan B vs. Plan A · P90';
  setAnimatedText('highlight-queue', formatNumber.format(planB.peak), animate, 42);
  byId('highlight-queue-detail').textContent = queueDifference === 0 ? 'Same peak as Plan A'
    : `${formatNumber.format(Math.abs(queueDifference))} ${queueDifference > 0 ? 'fewer' : 'more'} than Plan A`;
  setAnimatedText('highlight-staff', staffing ? desks(staffing.desks) : `>${maxDesks} desks`, animate, 84);
  byId('highlight-staff-detail').textContent = `For a ${minutes(settings.target)} P90 target`;
  const active = JSON.stringify(settings);
  presetButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(active === JSON.stringify(presets[button.dataset.scenario])));
  });
}

function setAnimatedText(id, value, animate = false, delay = 0) {
  const element = byId(id);
  const next = String(value);
  if (element.textContent === next) return;
  element.textContent = next;
  if (!animate || reducedMotion.matches) return;
  element.getAnimations().forEach((animation) => animation.cancel());
  element.animate([{ opacity: .5, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }], {
    duration: 260,
    delay,
    easing: 'cubic-bezier(.16,.8,.29,1)',
  });
}

function clearChartTransition() {
  outgoingChart?.remove();
  outgoingChart = null;
}

function captureChart(animate) {
  clearChartTransition();
  if (!animate || !plotVisible || reducedMotion.matches || !context || !chartSize) return null;
  const ghost = document.createElement('canvas');
  ghost.className = 'chart-layer chart-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.width = chart.width;
  ghost.height = chart.height;
  ghost.getContext('2d').drawImage(chart, 0, 0);
  return ghost;
}

function fadeChart(ghost) {
  if (!ghost) return;
  outgoingChart = ghost;
  chart.after(ghost);
  const motion = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, easing: 'ease-out' });
  const remove = () => { if (outgoingChart === ghost) clearChartTransition(); };
  motion.finished.then(remove, remove);
}

function render(animate = true) {
  const ghost = captureChart(animate);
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
  updateDesigner();
  byId('surge-fields').hidden = !settings.surge;
  byId('surge-key').hidden = !settings.surge;
  byId('surge-insight').hidden = !settings.surge;
  if (result.surgeImpact) {
    const { guestsServed, waitSaved } = result.surgeImpact;
    byId('surge-title').textContent = `Surge desk serves ${guestsServed} ${guestsServed === 1 ? 'guest' : 'guests'}`;
    byId('surge-detail').textContent = waitSaved > 0
      ? `Cuts Plan B’s 90th-percentile wait by ${minutes(waitSaved)} with ${minutes(settings.surgeLength)} of extra staffing.`
      : 'This shift leaves the 90th-percentile wait unchanged. Try moving it closer to the queue peak.';
  }
  byId('scenario-caption').textContent = `${formatNumber.format(result.effective.guests)} guests · ${minutes(settings.window)} arrival window${settings.stress ? ' · Stress test' : ''}`;
  updateHighlights(animate);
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
  byId('ticket-plan').textContent = `Plan B · ${desks(settings.desksB)}${settings.surge ? ' + surge' : ''}`;
  setAnimatedText('ticket-wait', minutes(result.planB.p90), animate);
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
  drawChart();
  setTime(0);
  fadeChart(ghost);
}

function axisStep(peak) {
  const rawStep = Math.max(peak, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rawStep));
  return ([1, 2, 2.5, 5, 10].find((step) => step * power >= rawStep) ?? 10) * power;
}

function resizeChart() {
  clearChartTransition();
  chartSize = chart.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  chart.width = playhead.width = Math.round(chartSize.width * ratio);
  chart.height = playhead.height = Math.round(chartSize.height * ratio);
  context?.setTransform(ratio, 0, 0, ratio, 0, 0);
  playheadContext?.setTransform(ratio, 0, 0, ratio, 0, 0);
  drawChart();
  drawPlayhead();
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
  context.font = '10px ui-monospace, Consolas, monospace';
  const top = 10;
  const bottom = height - 19;
  const left = Math.max(31, Math.ceil(context.measureText(axisLabel(step * 4)).width) + 10);
  const right = width - 11;
  const x = (minute) => left + (minute / range) * (right - left);
  const y = (value) => bottom - (value / (step * 4)) * (bottom - top);
  geometry = { left, right, top, bottom, range, x, y };

  if (result.surge && result.surge.start < range) {
    const surgeX = x(result.surge.start);
    context.fillStyle = '#efd08a29';
    context.fillRect(surgeX, top, x(Math.min(range, result.surge.end)) - surgeX, bottom - top);
  }

  context.fillStyle = '#c8b8c5';
  context.lineWidth = 1;
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const value = tick * step;
    const py = y(value);
    context.strokeStyle = tick === 0 ? '#7d6977' : '#413541';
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

  const series = queueView ? queueSeries : ['a', 'b'].map((side) => result.bins.map((bin) => [(bin.start + bin.end) / 2, bin[side]]));
  for (const [index, side] of ['a', 'b'].entries()) {
    const points = series[index];
    if (queueView) {
      context.beginPath();
      context.moveTo(left, bottom);
      for (const [minute, value] of points) context.lineTo(x(minute), y(value));
      context.lineTo(right, bottom);
      context.closePath();
      const gradient = context.createLinearGradient(0, top, 0, bottom);
      gradient.addColorStop(0, fills[side][0]);
      gradient.addColorStop(1, fills[side][1]);
      context.fillStyle = gradient;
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
      points.forEach(([minute, value]) => {
        if (value === null) return;
        context.beginPath();
        context.arc(x(minute), y(value), 2.4, 0, Math.PI * 2);
        context.fill();
      });
    }
  }
}

function drawPlayhead() {
  if (!playheadContext || !geometry) return;
  const cursorLayer = playheadContext;
  const { left, right, top, bottom, x, y } = geometry;
  cursorLayer.clearRect(0, 0, chartSize.width, chartSize.height);
  const queueView = mode === 'queue';
  if (!queueView && inspection === null) return;

  let minute;
  let values;
  if (queueView) {
    minute = inspection ?? time;
    values = [queueAt(result.planA.queue, minute), queueAt(result.planB.queue, minute)];
  } else {
    const bin = result.bins[inspection];
    minute = (bin.start + bin.end) / 2;
    values = [bin.a, bin.b];
    cursorLayer.fillStyle = '#d9b1e025';
    cursorLayer.fillRect(x(bin.start), top, x(bin.end) - x(bin.start), bottom - top);
  }
  const cursor = x(minute);
  if (queueView && playback && !reducedMotion.matches) {
    cursorLayer.fillStyle = '#93f1d91e';
    const trailStart = Math.max(left, cursor - 5);
    cursorLayer.fillRect(trailStart, top, Math.min(right, cursor + 5) - trailStart, bottom - top);
  }
  cursorLayer.strokeStyle = '#c7b1c7';
  cursorLayer.lineWidth = 1;
  cursorLayer.beginPath();
  cursorLayer.moveTo(cursor, top);
  cursorLayer.lineTo(cursor, bottom);
  cursorLayer.stroke();
  values.forEach((value, index) => {
    if (value === null) return;
    cursorLayer.beginPath();
    cursorLayer.arc(cursor, y(value), 4, 0, Math.PI * 2);
    cursorLayer.fillStyle = index === 0 ? colors.a : colors.b;
    cursorLayer.fill();
    cursorLayer.strokeStyle = '#231924';
    cursorLayer.stroke();
  });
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
  if (inspection !== null) clearChartTransition();
  drawPlayhead();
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
  const sliderTime = Math.round(time * 10) / 10;
  if (timeline.valueAsNumber !== sliderTime) timeline.value = sliderTime;
  const elapsed = time === 0 ? 'Doors open' : `${minutes(time)} elapsed`;
  const countA = queueAt(result.planA.queue, time);
  const countB = queueAt(result.planB.queue, time);
  setAnimatedText('elapsed', elapsed);
  setAnimatedText('replay-a', countA);
  setAnimatedText('replay-b', countB);
  const description = `${elapsed}. Plan A: ${countA} waiting. Plan B: ${countB} waiting.`;
  if (timeline.getAttribute('aria-valuetext') !== description) timeline.setAttribute('aria-valuetext', description);
  drawPlayhead();
}

function stopReplay() {
  if (!playback) return;
  cancelAnimationFrame(playback.frame);
  playback = null;
  delete replayPanel.dataset.playing;
  byId('play-text').textContent = 'Play rush';
  byId('play-icon').textContent = '▶';
  drawPlayhead();
}

function toggleReplay() {
  if (playback) {
    stopReplay();
    return;
  }
  clearChartTransition();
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
  replayPanel.dataset.playing = 'true';
  byId('play-text').textContent = 'Pause';
  byId('play-icon').textContent = 'Ⅱ';
}

function changeMode(nextMode, animate = true) {
  const ghost = captureChart(animate);
  stopReplay();
  mode = nextMode;
  const queueView = mode === 'queue';
  replayPanel.hidden = !queueView;
  byId('chart-measure').textContent = queueView ? 'Guests waiting' : '90th-percentile wait by arrival';
  chart.setAttribute('aria-label', queueView ? 'Queue size for Plan A and Plan B' : 'Wait time for Plan A and Plan B');
  drawChart();
  inspect(null);
  fadeChart(ghost);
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
  if (settings.pattern === 'custom') {
    const sum = settings.weights.reduce((total, value) => total + value, 0);
    lines.push(`Arrival shares in six equal blocks: ${settings.weights.map((weight) => `${formatNumber.format(100 * weight / sum)}%`).join(', ')}`, '');
  }
  for (const [label, plan] of [['A', planA], ['B', planB]]) {
    lines.push(`PLAN ${label} / ${desks(plan.desks).toUpperCase()}`,
      `90th-percentile wait: ${minutes(plan.p90)}`,
      `Peak queue: ${plan.peak} waiting${plan.peak > 0 ? ` at ${minutes(plan.peakTime)}` : ''}`,
      `Last check-in: ${minutes(plan.lastFinish)} after doors open`, '');
  }
  if (result.surge) lines.push(`Plan B surge desk: ${minutes(result.surge.start)} to ${minutes(result.surge.end)} after doors open, serving ${planB.surgeServed} guests.`, '');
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

function openShare() {
  stopReplay();
  const url = new URL(location.href);
  const shareSettings = new URLSearchParams({ scenario: JSON.stringify({ version: 1, settings }) });
  url.hash = shareSettings.toString();
  byId('share-url').value = url.href;
  byId('copy-status').textContent = '';
  shareDialog.showModal();
}

async function copyScenario() {
  const field = byId('share-url');
  try {
    await navigator.clipboard.writeText(field.value);
    byId('copy-status').textContent = 'Link copied.';
  } catch {
    field.focus();
    field.select();
    byId('copy-status').textContent = 'Link selected. Copy it from the field.';
  }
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
presetButtons.forEach((button) => button.addEventListener('click', () => {
  settings = { ...presets[button.dataset.scenario] };
  syncInputs();
  render();
}));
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
surge.addEventListener('change', () => {
  settings.surge = surge.checked;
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
byId('share').addEventListener('click', openShare);
byId('copy-scenario').addEventListener('click', copyScenario);
document.querySelectorAll('a[href^="#"]').forEach((link) => link.addEventListener('click', (event) => {
  const destination = byId(link.hash.slice(1));
  if (!destination) return;
  event.preventDefault();
  destination.focus({ preventScroll: true });
  destination.scrollIntoView();
}));
byId('play').addEventListener('click', toggleReplay);
timeline.addEventListener('input', () => {
  stopReplay();
  clearChartTransition();
  inspection = null;
  tooltip.hidden = true;
  setTime(timeline.valueAsNumber);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) stopReplay(); });
chart.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'touch' || playback) return;
  latestPointer = event;
  if (pointerFrame) return;
  pointerFrame = requestAnimationFrame(() => {
    pointerFrame = 0;
    inspectPointer(latestPointer);
  });
});
function cancelPointerFrame() {
  if (pointerFrame) cancelAnimationFrame(pointerFrame);
  pointerFrame = 0;
}
chart.addEventListener('click', (event) => {
  cancelPointerFrame();
  inspectPointer(event, true);
});
chart.addEventListener('pointerleave', (event) => {
  cancelPointerFrame();
  if (event.pointerType === 'mouse') inspect(null);
});
chart.addEventListener('blur', () => {
  cancelPointerFrame();
  inspect(null);
});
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
new IntersectionObserver(([entry]) => { plotVisible = entry.isIntersecting; }).observe(chart);
reducedMotion.addEventListener('change', (event) => {
  if (!event.matches) return;
  clearChartTransition();
  stopReplay();
});
syncInputs();
render(false);
changeMode(modes.find((radio) => radio.checked).value, false);
resizeChart();
