// -----------------------------------------------------------------------------
// What a series of quarter hours of forecast power says: the power now, the
// energy of today, of the rest of today and of tomorrow, the peak, the runs
// above a threshold, the sunniest window. Pure functions: the clock and the
// time zone are arguments.
//
// A slot is { start (ms, UTC), kw }: the predicted power at `start`, held for
// the quarter hour (the API gives an instant every 15 minutes; holding it is
// the step the model works at).
// -----------------------------------------------------------------------------

import { SLOT_MS } from './quartz.js';
import { startOfDay, startOfNextDay } from './time.js';

const HOUR = 60 * 60 * 1000;
const SLOT_HOURS = SLOT_MS / HOUR;

/** kWh with 0.01 precision; `+ 0` turns -0 into 0. */
export const roundKwh = (value) => Math.round(value * 100) / 100 + 0;
/** W, whole. */
export const toWatts = (kw) => Math.round(kw * 1000) + 0;

/**
 * The total of several installations, slot by slot: a slot one of them does
 * not know counts as zero for it.
 * @param {Array<Array<{ start: number, kw: number }>>} series
 */
export function sumSlots(series) {
  const total = new Map();
  for (const slots of series) {
    for (const { start, kw } of slots) {
      total.set(start, (total.get(start) ?? 0) + kw);
    }
  }
  return [...total.entries()].sort(([a], [b]) => a - b).map(([start, kw]) => ({ start, kw }));
}

/**
 * @param {Array<{ start: number, kw: number }>} slots sorted
 * @param {number} from ms, included
 * @param {number} to ms, excluded
 */
export const slotsBetween = (slots, from, to) =>
  slots.filter((slot) => slot.start >= from && slot.start < to);

const energy = (slots) => slots.reduce((sum, slot) => sum + slot.kw * SLOT_HOURS, 0);

/** Whether `slots` cover [from, to) but for `slack` missing quarter hours. */
const covers = (slots, from, to, slack = 0) =>
  slots.length > 0 && slots.length >= Math.round((to - from) / SLOT_MS) - slack;

/**
 * Everything the device, the widget and the scenes read, at one instant.
 * A value the series does not cover is null.
 * @param {Array<{ start: number, kw: number }>} slots sorted
 * @param {number} at ms
 * @param {string} timeZone
 */
export function summarize(slots, at, timeZone) {
  const todayStart = startOfDay(at, timeZone);
  const tomorrowStart = startOfNextDay(at, timeZone);
  const tomorrowEnd = startOfNextDay(tomorrowStart, timeZone);
  const today = slotsBetween(slots, todayStart, tomorrowStart);
  const tomorrow = slotsBetween(slots, tomorrowStart, tomorrowEnd);
  const currentStart = Math.floor(at / SLOT_MS) * SLOT_MS;
  const current = slots.find((slot) => slot.start === currentStart) ?? null;

  // The rest of today: the part of the current quarter hour still to come,
  // then the next ones.
  const ahead = today.filter((slot) => slot.start + SLOT_MS > at);
  const remaining = ahead.reduce(
    (sum, slot) => sum + slot.kw * (Math.min(SLOT_MS, slot.start + SLOT_MS - at) / HOUR),
    0,
  );

  const todayKnown = covers(today, todayStart, tomorrowStart);
  const peak = today.reduce(
    (best, slot) => (best === null || slot.kw > best.kw ? slot : best),
    null,
  );

  return {
    at,
    timeZone,
    slots,
    today,
    tomorrow,
    current,
    powerNowW: current ? toWatts(current.kw) : null,
    energyTodayKwh: todayKnown ? roundKwh(energy(today)) : null,
    remainingTodayKwh: covers(ahead, currentStart, tomorrowStart) ? roundKwh(remaining) : null,
    // A 25-hour day ends with a night hour the 48 hours of the API may miss.
    energyTomorrowKwh: covers(tomorrow, tomorrowStart, tomorrowEnd, 4)
      ? roundKwh(energy(tomorrow))
      : null,
    // Only from a complete day: a half-known day has a wrong peak.
    peakToday: todayKnown && peak && peak.kw > 0 ? peak : null,
    lastEnd: slots.length > 0 ? slots.at(-1).start + SLOT_MS : null,
  };
}

/**
 * The run of consecutive slots from `index` whose power reaches `kw`. A
 * single quarter hour under it between two above (a passing cloud, a model
 * hovering at the threshold) does not end the run: a scene must not start
 * the washing machine twice for one sunny afternoon.
 * @param {Array<{ start: number, kw: number }>} slots sorted
 * @param {number} index
 * @param {number} kw
 * @returns {{ end: number, minutes: number, kwh: number } | null}
 */
export function runFrom(slots, index, kw) {
  let last = index;
  if (!slots[index] || slots[index].kw < kw) {
    return null;
  }
  const next = (i) =>
    slots[i + 1] && slots[i + 1].start === slots[i].start + SLOT_MS ? slots[i + 1] : null;
  for (;;) {
    const one = next(last);
    if (one && one.kw >= kw) {
      last += 1;
    } else if (one && next(last + 1) && next(last + 1).kw >= kw) {
      last += 2;
    } else {
      break;
    }
  }
  const end = slots[last].start + SLOT_MS;
  return {
    end,
    minutes: Math.round((end - slots[index].start) / 60000),
    kwh: roundKwh(energy(slots.slice(index, last + 1))),
  };
}

/**
 * The run of `count` consecutive slots, all within [from, to), that produces
 * the most energy; the earliest of equals.
 * @param {Array<{ start: number, kw: number }>} slots sorted
 * @param {number} from ms (a slot start)
 * @param {number} to ms
 * @param {number} count
 * @returns {{ start: number, end: number, kwh: number, averageW: number } | null}
 */
export function bestWindow(slots, from, to, count) {
  const candidates = slotsBetween(slots, from, to);
  let best = null;
  for (let i = 0; i + count <= candidates.length; i += 1) {
    const run = candidates.slice(i, i + count);
    // A hole in the forecast breaks the run.
    if (run.at(-1).start - run[0].start !== (count - 1) * SLOT_MS) {
      continue;
    }
    const kwh = energy(run);
    if (best === null || kwh > best.kwh + 1e-9) {
      best = { start: run[0].start, end: run.at(-1).start + SLOT_MS, kwh };
    }
  }
  if (best === null) {
    return null;
  }
  const hours = (best.end - best.start) / HOUR;
  return { ...best, kwh: roundKwh(best.kwh), averageW: toWatts(best.kwh / hours) };
}
