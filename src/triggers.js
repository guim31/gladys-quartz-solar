// -----------------------------------------------------------------------------
// Scene trigger (manifest `scene_triggers`, Gladys 5.1+).
//
//   production_above_started  the forecast production of all the
//                             installations reaches a threshold now, and stays
//                             above it at least the chosen time: start the
//                             washing machine, the water heater, the pool pump.
//
// What a device state cannot say: a scene on "power now above 1 500 W" fires
// on the first sunny quarter hour, even when a cloud comes ten minutes later;
// this one knows the run ahead, its end and its energy. Once fired, the same
// choice stays silent until that run ends (src/app.js), extended while the
// forecast says the run goes on: once per sunny run, not every quarter hour.
//
// The core filters scene events on equality and membership only, so the
// scene author picks the threshold and the duration in required selects, and
// the integration fires one event per choice that matches: at most 40 at the
// start of a quarter hour, far from the 300 per minute of the core.
// -----------------------------------------------------------------------------

import { runFrom } from './solar.js';
import { clockTime } from './time.js';

export const TRIGGER = {
  PRODUCTION_ABOVE: 'production_above_started',
};

/** The values the scene author can pick, as declared in the manifest options. */
export const THRESHOLDS_W = ['250', '500', '750', '1000', '1500', '2000', '3000', '5000'];
export const DURATIONS_MIN = ['15', '30', '60', '120', '180'];

/**
 * The runs that matter when `slot` begins, for every threshold.
 * @param {Array<{ start: number, kw: number }>} slots the total, sorted
 * @param {{ start: number, kw: number }} slot
 * @param {string} timeZone clock of the times sent
 * @returns {{ events: Array<{ key: string, id: string, until: number, data: object }>,
 *   runs: Array<{ id: string, until: number }> }} `events` to fire; `runs`
 *   every choice the slot belongs to a run of, to extend their silence
 */
export function eventsForSlot(slots, slot, timeZone) {
  const index = slots.indexOf(slot);
  const events = [];
  const runs = [];
  if (index < 0) {
    return { events, runs };
  }
  for (const threshold of THRESHOLDS_W) {
    const run = runFrom(slots, index, Number(threshold) / 1000);
    if (!run) {
      continue;
    }
    for (const duration of DURATIONS_MIN) {
      const id = `${TRIGGER.PRODUCTION_ABOVE}:${threshold}:${duration}`;
      runs.push({ id, until: run.end });
      if (run.minutes < Number(duration)) {
        continue;
      }
      events.push({
        key: TRIGGER.PRODUCTION_ABOVE,
        id,
        until: run.end,
        data: {
          threshold,
          duration,
          power: Math.round(slot.kw * 1000),
          end_time: clockTime(new Date(run.end), timeZone),
          minutes: run.minutes,
          energy: run.kwh,
        },
      });
    }
  }
  return { events, runs };
}
