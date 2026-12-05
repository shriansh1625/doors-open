'use strict';

const { defaults, limits, patterns, compare } = DoorsModel;
const byId = (id) => document.getElementById(id);
const inputs = Object.keys(limits).map(byId);
const radios = [...document.querySelectorAll('[name="pattern"]')];
const chart = byId('chart');
const context = chart.getContext('2d');
const tooltip = byId('tooltip');
const useStaffing = byId('apply-staffing');
const colors = { a: '#754ec9', b: '#12755f' };
const storageKey = 'doors-open-v1';
const formatNumber = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

let settings = readSettings();
let result;
let selection = null;
let geometry;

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
  } catch {
    // Private sessions can block access to browser storage.
  }
  return saved;
}

function syncInputs() {
  inputs.forEach((input) => { input.value = settings[input.id]; });
  radios.forEach((radio) => { radio.checked = radio.value === settings.pattern; });
}

function minutes(value) {
  if (value > 0 && value < 0.05) return '<0.1 min';
  return `${formatNumber.format(value)} min`;
}

function staffingCopy() {
  const { staffing, maxDesks } = result;
  if (!staffing) return {
    title: `More than ${maxDesks} desks needed`,
    detail: `None of the modeled desk counts meet your ${minutes(settings.target)} P90 target. Try spreading arrivals or shortening check-in.`,
  };
  return {
    title: `Plan for ${staffing.desks} ${staffing.desks === 1 ? 'desk' : 'desks'}`,
    detail: `Fewest desks that meet your ${minutes(settings.target)} P90 target. Estimated P90 wait is ${minutes(staffing.p90)}.`,
  };
}

function render() {
  result = compare(settings);
  byId('pattern-note').textContent = patterns[settings.pattern].note;
  for (const [side, plan] of [['a', result.planA], ['b', result.planB]]) {
    byId(`wait-${side}`).textContent = minutes(plan.p90);
    byId(`queue-${side}`).textContent = formatNumber.format(plan.peak);
    byId(`clear-${side}`).textContent = minutes(plan.lastFinish);
  }
  const { title, detail } = staffingCopy();
  byId('staff-title').textContent = title;
  byId('staff-detail').textContent = detail;
  useStaffing.hidden = !result.staffing || result.staffing.desks === settings.desksB;
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // The simulator remains usable when settings cannot be saved.
  }
  selectBin(null);
}

function axisStep(peak) {
  const rawStep = Math.max(peak, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rawStep));
  return ([1, 2, 2.5, 5, 10].find((step) => step * power >= rawStep) ?? 10) * power;
}

function drawChart() {
  if (!context || !result) return;
  const { width, height } = chart.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (chart.width !== pixelWidth) chart.width = pixelWidth;
  if (chart.height !== pixelHeight) chart.height = pixelHeight;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  const step = axisStep(Math.max(...result.bins.flatMap(({ a, b }) => [a ?? 0, b ?? 0])));
  context.font = '11px Segoe UI, system-ui, sans-serif';
  const top = 12;
  const bottom = height - 23;
  const left = Math.max(35, Math.ceil(context.measureText(`${formatNumber.format(step * 4)}m`).width) + 9);
  const right = width - 11;
  const x = (time) => left + (time / settings.window) * (right - left);
  const y = (wait) => bottom - (wait / (step * 4)) * (bottom - top);
  geometry = { left, right, x };

  context.fillStyle = '#635f71';
  context.lineWidth = 1;
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const value = tick * step;
    const py = y(value);
    context.strokeStyle = tick === 0 ? '#aaa4b4' : '#e9e5de';
    context.beginPath();
    context.moveTo(left, py);
    context.lineTo(right, py);
    context.stroke();
    context.fillText(`${formatNumber.format(value)}m`, left - 7, py);
  }

  for (let tick = 0; tick <= 4; tick++) {
    const time = tick * settings.window / 4;
    context.textAlign = tick === 4 ? 'right' : 'center';
    context.fillText(formatNumber.format(time), x(time), bottom + 13);
  }

  if (selection !== null) {
    const bin = result.bins[selection];
    context.fillStyle = '#eae5f4';
    context.fillRect(x(bin.start), top, x(bin.end) - x(bin.start), bottom - top);
  }

  for (const side of ['a', 'b']) {
    context.strokeStyle = colors[side];
    context.fillStyle = colors[side];
    context.lineWidth = 2.7;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    if (side === 'b') context.setLineDash([5, 4]);
    context.beginPath();
    let connected = false;
    for (const bin of result.bins) {
      if (bin[side] === null) {
        connected = false;
        continue;
      }
      const px = x((bin.start + bin.end) / 2);
      const py = y(bin[side]);
      if (connected) context.lineTo(px, py);
      else context.moveTo(px, py);
      connected = true;
    }
    context.stroke();
    context.setLineDash([]);
    for (const [index, bin] of result.bins.entries()) {
      if (bin[side] === null) continue;
      context.beginPath();
      context.arc(x((bin.start + bin.end) / 2), y(bin[side]), index === selection ? 4 : 2.5, 0, Math.PI * 2);
      context.fill();
    }
  }
}

function selectBin(index, announce = false) {
  selection = index;
  drawChart();
  tooltip.hidden = index === null;
  if (index === null) return;
  const bin = result.bins[index];
  const range = `${formatNumber.format(bin.start)}–${formatNumber.format(bin.end)} min`;
  const detail = bin.guests
    ? [`${bin.guests} ${bin.guests === 1 ? 'arrival' : 'arrivals'}`, `Plan A · ${minutes(bin.a)}`, `Plan B · ${minutes(bin.b)}`]
    : ['No arrivals'];
  const heading = document.createElement('strong');
  heading.textContent = range;
  tooltip.replaceChildren(heading, ...detail.map((line) => {
    const text = document.createElement('span');
    text.textContent = line;
    return text;
  }));
  const center = geometry.x((bin.start + bin.end) / 2);
  tooltip.style.left = `${Math.max(0, Math.min(center + 9, chart.clientWidth - tooltip.offsetWidth))}px`;
  if (announce) byId('chart-live').textContent = [range, ...detail].join('. ');
}

function inspectPointer(event) {
  if (!geometry) return;
  const { left, right } = geometry;
  const position = event.clientX - chart.getBoundingClientRect().left;
  const fraction = (position - left) / (right - left);
  const index = Math.max(0, Math.min(result.bins.length - 1, Math.floor(fraction * result.bins.length)));
  if (index !== selection) selectBin(index);
}

function downloadBrief() {
  const { planA, planB } = result;
  const { title, detail } = staffingCopy();
  const lines = [
    'DOORS OPEN / CREW BRIEF', '',
    `${formatNumber.format(settings.guests)} guests expected over ${minutes(settings.window)}.`,
    `${patterns[settings.pattern].name}. ${patterns[settings.pattern].note}`,
    `${settings.seconds} seconds typical check-in time per guest. One volunteer per desk.`,
    `Target. At least 9 in 10 guests wait ${minutes(settings.target)} or less.`, '',
  ];
  for (const [label, plan] of [['A', planA], ['B', planB]]) {
    lines.push(`PLAN ${label} / ${plan.desks} ${plan.desks === 1 ? 'DESK' : 'DESKS'}`,
      `90th-percentile wait: ${minutes(plan.p90)}`,
      `Peak queue: ${plan.peak} waiting`,
      `Last check-in: ${minutes(plan.lastFinish)} after doors open`, '');
  }
  lines.push('STAFFING ESTIMATE', `${title}. ${detail}`, '',
    'Planning estimates use synthetic arrivals and variable check-in times.', '');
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
chart.addEventListener('pointermove', inspectPointer);
chart.addEventListener('pointerdown', inspectPointer);
chart.addEventListener('pointerleave', (event) => {
  if (event.pointerType === 'mouse') selectBin(null);
});
chart.addEventListener('blur', () => selectBin(null));
chart.addEventListener('keydown', (event) => {
  const last = result.bins.length - 1;
  const indexes = {
    ArrowLeft: selection === null ? last : Math.max(0, selection - 1),
    ArrowRight: selection === null ? 0 : Math.min(last, selection + 1),
    Home: 0,
    End: last,
    Escape: null,
  };
  if (!Object.hasOwn(indexes, event.key)) return;
  event.preventDefault();
  selectBin(indexes[event.key], true);
});
new ResizeObserver(() => selectBin(selection)).observe(chart);
syncInputs();
render();
