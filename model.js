'use strict';

const DoorsModel = (() => {
  const defaults = Object.freeze({
    pattern: 'early', guests: 240, window: 30, seconds: 24, target: 5, desksA: 2, desksB: 4, stress: false,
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

  function simulate(guests, deskCount, trackQueue = false) {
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
      if (trackQueue && wait > 0) queueChanges.push([arrives, 1], [starts, -1]);
      return wait;
    });

    queueChanges.sort(([timeA], [timeB]) => timeA - timeB);
    const queue = [];
    let waiting = 0;
    let peak = 0;
    let peakTime = 0;
    for (let index = 0; index < queueChanges.length;) {
      const time = queueChanges[index][0];
      do {
        waiting += queueChanges[index][1];
        index++;
      } while (index < queueChanges.length && queueChanges[index][0] === time);
      queue.push([time, waiting]);
      if (waiting > peak) {
        peak = waiting;
        peakTime = time;
      }
    }

    return { desks: deskCount, waits, p90: percentile90(waits), peak, peakTime, queue, lastFinish: Math.max(...nextFree) };
  }

  function queueAt(queue, minute) {
    let low = 0;
    let high = queue.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (queue[middle][0] <= minute) low = middle + 1;
      else high = middle;
    }
    return low === 0 ? 0 : queue[low - 1][1];
  }

  function findStaffing(guests, target, knownPlans = []) {
    for (let desks = 1; desks <= limits.desksB[1]; desks++) {
      const plan = knownPlans.find((option) => option.desks === desks) ?? simulate(guests, desks);
      if (plan.p90 <= target) return { desks: plan.desks, p90: plan.p90 };
    }
    return null;
  }

  function compare(settings) {
    const busy = { ...settings, guests: Math.ceil(settings.guests * 6 / 5), seconds: settings.seconds * 1.25 };
    const effective = settings.stress ? busy : settings;
    const guests = makeGuests(effective);
    const planA = simulate(guests, settings.desksA, true);
    const planB = settings.desksA === settings.desksB ? planA : simulate(guests, settings.desksB, true);
    const staffing = findStaffing(guests, settings.target, [planA, planB]);
    const busyStaffing = settings.stress ? staffing : findStaffing(makeGuests(busy), settings.target);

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
      planA, planB, staffing, busyStaffing, effective, maxDesks: limits.desksB[1],
      duration: Math.ceil(Math.max(settings.window, planA.lastFinish, planB.lastFinish)),
      bins: bins.map(({ start, end, waitsA, waitsB }) => ({
        start, end, guests: waitsA.length, a: percentile90(waitsA), b: percentile90(waitsB),
      })),
    };
  }

  return { defaults, limits, patterns, compare, queueAt };
})();
