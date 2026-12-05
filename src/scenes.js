// -----------------------------------------------------------------------------
// Scene action (manifest `scene_actions`, Gladys 5.1+).
//
//   find_sunniest_window  the N consecutive hours, from now within the
//                         chosen time, when all the installations together
//                         are forecast to produce the most: the scene starts
//                         the appliance now (`starts_now`) or waits until
//                         `start_time`.
//
// Quarter hours: the window starts on a quarter hour, the current one
// included (a scene run at 11:05 can start at once in the 11:00 window).
// -----------------------------------------------------------------------------

import { SLOT_MS } from './quartz.js';
import { bestWindow } from './solar.js';
import { clockTime, localDay } from './time.js';

const HOUR = 60 * 60 * 1000;

export const SCENE_ACTION = { SUNNIEST_WINDOW: 'find_sunniest_window' };

/** The values the scene author can pick, as declared in the manifest options. */
export const ACTION_HOURS = ['0.5', '1', '1.5', '2', '3', '4', '6'];
export const ACTION_WITHIN = ['6', '12', '24', '36'];

/**
 * @param {ReturnType<typeof import('./solar.js').summarize>} total
 * @param {Record<string, unknown>} [fields]
 * @returns {{ invalid: string } | { none: true } | { outputs: object }}
 */
export function findSunniestWindow(total, fields = {}) {
  const hours = String(fields.hours ?? '');
  const within = String(fields.within ?? '');
  if (!ACTION_HOURS.includes(hours)) {
    return { invalid: 'hours' };
  }
  if (!ACTION_WITHIN.includes(within)) {
    return { invalid: 'within' };
  }
  const from = Math.floor(total.at / SLOT_MS) * SLOT_MS;
  const count = Math.round((Number(hours) * HOUR) / SLOT_MS);
  const window = bestWindow(total.slots, from, total.at + Number(within) * HOUR, count);
  // No sun at all in the time given (night, or a forecast too short) is a
  // failure: the scene must not start the appliance on "nothing found".
  if (window === null || window.kwh <= 0) {
    return { none: true };
  }
  const { timeZone } = total;
  return {
    outputs: {
      starts_now: window.start === from,
      start_date: localDay(new Date(window.start), timeZone),
      start_time: clockTime(new Date(window.start), timeZone),
      end_time: clockTime(new Date(window.end), timeZone),
      energy: window.kwh,
      average_power: window.averageW,
      minutes_to_start: Math.max(0, Math.round((window.start - total.at) / 60000)),
    },
  };
}
