'use strict';

const DoorsModel = (() => {
  const defaults = Object.freeze({
    pattern: 'early', guests: 240, window: 30, seconds: 24, target: 5, desksA: 2, desksB: 4, stress: false,
    weights: Object.freeze([6, 4, 2, 2, 2, 1]), surge: false, surgeStart: 5, surgeLength: 10,
  });
  const limits = Object.freeze({
    guests: [1, 1500], window: [5, 120], seconds: [5, 180], target: [1, 60],
    desksA: [1, 12], desksB: [1, 12],
    surgeStart: [0, 120], surgeLength: [1, 60],
  });
  const patterns = Object.freeze({
    early: { name: 'Early rush', note: '60% arrive in the first 30% of the window.', fraction: 0.6, breakpoint: 0.3 },
    steady: { name: 'Steady', note: 'Guests are spread evenly across the window.', fraction: 0.5, breakpoint: 0.5 },
    late: { name: 'Late rush', note: '60% arrive in the final 30% of the window.', fraction: 0.4, breakpoint: 0.7 },
    custom: { name: 'Custom', note: 'Shape arrivals across six equal time blocks.' },
  });

  function arrivalCurve(settings) {
    if (settings.pattern !== 'custom') {
      const { fraction, breakpoint } = patterns[settings.pattern];
      return (quantile) => quantile <= fraction
        ? (quantile / fraction) * breakpoint
        : breakpoint + ((quantile - fraction) / (1 - fraction)) * (1 - breakpoint);
    }

    const weights = settings.weights;
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const blocks = [];
    let running = 0;
    weights.forEach((weight, index) => {
      if (!weight) return;
      blocks.push({ index, start: running, end: running + weight });
      running += weight;
    });
    return (quantile) => {
      const block = blocks.find(({ end }) => quantile * total < end) ?? blocks.at(-1);
      return (block.index + (quantile * total - block.start) / (block.end - block.start)) / weights.length;
    };
  }

  function makeGuests(settings) {
    const arrivalPortion = arrivalCurve(settings);
    let seed = 1337;
    return Array.from({ length: settings.guests }, (_, index) => {
      const quantile = (index + 0.5) / settings.guests;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return {
        arrives: arrivalPortion(quantile) * settings.window,
        takes: (settings.seconds / 60) * (0.65 + 0.7 * (seed / 4294967296)),
      };
    });
  }

  function percentile90(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.ceil(0.9 * sorted.length) - 1];
  }

  function simulate(guests, deskCount, trackQueue = false, surge = null) {
    const nextFree = Array(deskCount).fill(0);
    const queueChanges = [];
    let surgeFree = surge?.start ?? Infinity;
    let surgeServed = 0;
    const waits = guests.map(({ arrives, takes }) => {
      let earliestDesk = 0;
      for (let desk = 1; desk < deskCount; desk++) {
        if (nextFree[desk] < nextFree[earliestDesk]) earliestDesk = desk;
      }
      let starts = Math.max(arrives, nextFree[earliestDesk]);
      const surgeStarts = Math.max(arrives, surgeFree);
      if (surge && surgeStarts < surge.end && surgeStarts < starts) {
        starts = surgeStarts;
        surgeFree = starts + takes;
        surgeServed++;
      } else {
        nextFree[earliestDesk] = starts + takes;
      }
      const wait = starts - arrives;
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

    return { desks: deskCount, waits, p90: percentile90(waits), peak, peakTime, queue, surgeServed,
      lastFinish: Math.max(...nextFree, surgeServed ? surgeFree : 0) };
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
    const surge = settings.surge ? { start: settings.surgeStart, end: settings.surgeStart + settings.surgeLength } : null;
    const regularB = settings.desksA === settings.desksB ? planA : simulate(guests, settings.desksB, !surge);
    const planB = surge ? simulate(guests, settings.desksB, true, surge) : regularB;
    const staffing = findStaffing(guests, settings.target, [planA, regularB]);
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
      planA, planB, staffing, busyStaffing, effective, surge, maxDesks: limits.desksB[1],
      surgeImpact: surge ? { waitSaved: regularB.p90 - planB.p90, guestsServed: planB.surgeServed } : null,
      duration: Math.ceil(Math.max(settings.window, planA.lastFinish, planB.lastFinish, surge?.end ?? 0)),
      bins: bins.map(({ start, end, waitsA, waitsB }) => ({
        start, end, guests: waitsA.length, a: percentile90(waitsA), b: percentile90(waitsB),
      })),
    };
  }

  return { defaults, limits, patterns, compare, queueAt };
})();
