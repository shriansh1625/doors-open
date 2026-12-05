'use strict';

const DoorsModel = (() => {
  const defaults = Object.freeze({
    pattern: 'early', guests: 240, window: 30, seconds: 24, target: 5, desksA: 2, desksB: 4,
  });
  const limits = Object.freeze({
    guests: [1, 1500], window: [5, 120], seconds: [5, 180], target: [1, 60],
    desksA: [1, 12], desksB: [1, 12],
  });
  const patterns = Object.freeze({
    early: { name: 'Early rush', note: '60% arrive in the first 30% of the window.', fraction: 0.6, breakpoint: 0.3 },
    steady: { name: 'Steady', note: 'Guests are spread evenly across the window.', fraction: 0.5, breakpoint: 0.5 },
    late: { name: 'Late rush', note: '60% arrive in the final 30% of the window.', fraction: 0.4, breakpoint: 0.7 },
  });

  function makeGuests(settings) {
    const { fraction, breakpoint } = patterns[settings.pattern];
    let seed = 1337;
    return Array.from({ length: settings.guests }, (_, index) => {
      const quantile = (index + 0.5) / settings.guests;
      const portion = quantile <= fraction
        ? (quantile / fraction) * breakpoint
        : breakpoint + ((quantile - fraction) / (1 - fraction)) * (1 - breakpoint);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return {
        arrives: portion * settings.window,
        takes: (settings.seconds / 60) * (0.65 + 0.7 * (seed / 4294967296)),
      };
    });
  }

  function percentile90(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.ceil(0.9 * sorted.length) - 1];
  }

  function simulate(guests, deskCount) {
    const nextFree = Array(deskCount).fill(0);
    const queueChanges = [];
    const waits = guests.map(({ arrives, takes }) => {
      let earliestDesk = 0;
      for (let desk = 1; desk < deskCount; desk++) {
        if (nextFree[desk] < nextFree[earliestDesk]) earliestDesk = desk;
      }
      const starts = Math.max(arrives, nextFree[earliestDesk]);
      const wait = starts - arrives;
      nextFree[earliestDesk] = starts + takes;
      if (wait > 0) queueChanges.push([arrives, 1], [starts, -1]);
      return wait;
    });

    queueChanges.sort(([timeA, changeA], [timeB, changeB]) => (timeA - timeB) || (changeA - changeB));
    let waiting = 0;
    let peak = 0;
    for (const [, change] of queueChanges) {
      waiting += change;
      peak = Math.max(peak, waiting);
    }

    return { desks: deskCount, waits, p90: percentile90(waits), peak, lastFinish: Math.max(...nextFree) };
  }

  function compare(settings) {
    const guests = makeGuests(settings);
    const simulations = new Map();
    function run(desks) {
      if (!simulations.has(desks)) simulations.set(desks, simulate(guests, desks));
      return simulations.get(desks);
    }

    const planA = run(settings.desksA);
    const planB = run(settings.desksB);
    const maxDesks = limits.desksB[1];
    let staffing = null;
    for (let desks = 1; desks <= maxDesks; desks++) {
      const plan = run(desks);
      if (plan.p90 <= settings.target) {
        staffing = plan;
        break;
      }
    }

    const binCount = 12;
    const width = settings.window / binCount;
    const bins = Array.from({ length: binCount }, (_, index) => ({
      start: width * index, end: width * (index + 1), waitsA: [], waitsB: [],
    }));
    guests.forEach((guest, index) => {
      const bin = bins[Math.min(Math.floor(guest.arrives / width), binCount - 1)];
      bin.waitsA.push(planA.waits[index]);
      bin.waitsB.push(planB.waits[index]);
    });

    return {
      planA, planB, staffing, maxDesks,
      bins: bins.map(({ start, end, waitsA, waitsB }) => ({
        start, end, guests: waitsA.length, a: percentile90(waitsA), b: percentile90(waitsB),
      })),
    };
  }

  return { defaults, limits, patterns, compare };
})();
