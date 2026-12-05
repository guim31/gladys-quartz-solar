// -----------------------------------------------------------------------------
// One device per installation: its forecast production.
//
// Its external id is built on the slot of the configuration ("pv1"), the only
// identity an installation has here. Feature keys are forever, like the ids
// built on them.
//
// Same features as the Forecast.Solar integration (prohand), so the two
// sources can be compared side by side: power now in W, energies of today,
// the rest of today and tomorrow in kWh (`energy-production-sensor`), plus
// the peak of today (power, and its time as text, clock of Gladys).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { DEVICE_NAMES, NAMES } from './i18n.js';
import { clockTime } from './time.js';
import { toWatts } from './solar.js';

const DEVICE_TYPE = 'installation';

export const FEATURE = {
  POWER_NOW: 'power_now',
  ENERGY_TODAY: 'energy_today',
  ENERGY_REMAINING_TODAY: 'energy_remaining_today',
  ENERGY_TOMORROW: 'energy_tomorrow',
  PEAK_POWER_TODAY: 'peak_power_today',
  PEAK_TIME_TODAY: 'peak_time_today',
};

// Display bounds only (the core never applies them): the largest peak power
// the configuration takes (10 MWp), and its energy of a long summer day.
const POWER_BOUNDS = { min: 0, max: 10000000 };
const ENERGY_BOUNDS = { min: 0, max: 200000 };
// text/text: min and max are NOT NULL in the core (422 on "Add to Gladys").
const TEXT_BOUNDS = { min: 0, max: 0 };

/**
 * @param {object} gladys
 * @param {number} slot
 */
export function deviceIds(gladys, slot) {
  return gladys.externalIds(DEVICE_TYPE, `pv${slot}`);
}

/**
 * @param {object} gladys
 * @param {{ slot: number, capacityKwp: number, tilt: number, orientation: number }} installation
 * @param {{ language: string }} config
 */
export function buildDevice(gladys, installation, config) {
  const ids = deviceIds(gladys, installation.slot);
  const names = NAMES[config.language];
  const sensor = (key, category, type, bounds, extra = {}) => ({
    name: names[key],
    external_id: ids.feature(key),
    category,
    type,
    ...bounds,
    read_only: true,
    has_feedback: false,
    keep_history: true,
    ...extra,
  });
  const power = (key) =>
    sensor(
      key,
      DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR,
      DEVICE_FEATURE_TYPES.ENERGY_PRODUCTION_SENSOR.POWER,
      POWER_BOUNDS,
      { unit: DEVICE_FEATURE_UNITS.WATT },
    );
  const energy = (key) =>
    sensor(
      key,
      DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR,
      DEVICE_FEATURE_TYPES.ENERGY_PRODUCTION_SENSOR.DAILY_PRODUCTION,
      ENERGY_BOUNDS,
      { unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR },
    );

  return {
    name: DEVICE_NAMES[config.language][installation.slot],
    external_id: ids.device,
    model: `${installation.capacityKwp} kWp · ${installation.tilt}° · ${installation.orientation}°`,
    // Polled once a minute by the core when it does (Gladys#3198: often not):
    // the container's own timer does the work, onPoll is the fallback.
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    features: [
      power(FEATURE.POWER_NOW),
      energy(FEATURE.ENERGY_TODAY),
      energy(FEATURE.ENERGY_REMAINING_TODAY),
      energy(FEATURE.ENERGY_TOMORROW),
      power(FEATURE.PEAK_POWER_TODAY),
      sensor(
        FEATURE.PEAK_TIME_TODAY,
        DEVICE_FEATURE_CATEGORIES.TEXT,
        DEVICE_FEATURE_TYPES.TEXT.TEXT,
        TEXT_BOUNDS,
        { keep_history: false },
      ),
    ],
  };
}

/**
 * The states of a device for a summary. A value the summary does not know
 * is left out: the feature keeps its last state rather than a made-up one.
 * @param {object} gladys
 * @param {number} slot
 * @param {ReturnType<typeof import('./solar.js').summarize>} summary
 */
export function buildStates(gladys, slot, summary) {
  const ids = deviceIds(gladys, slot);
  const states = [];
  const number = (key, value) => {
    if (value !== null) {
      states.push({ device_feature_external_id: ids.feature(key), state: value });
    }
  };
  number(FEATURE.POWER_NOW, summary.powerNowW);
  number(FEATURE.ENERGY_TODAY, summary.energyTodayKwh);
  number(FEATURE.ENERGY_REMAINING_TODAY, summary.remainingTodayKwh);
  number(FEATURE.ENERGY_TOMORROW, summary.energyTomorrowKwh);
  if (summary.energyTodayKwh !== null) {
    // A day without sun has a peak of 0 W, and no time for it.
    number(FEATURE.PEAK_POWER_TODAY, summary.peakToday ? toWatts(summary.peakToday.kw) : 0);
    states.push({
      device_feature_external_id: ids.feature(FEATURE.PEAK_TIME_TODAY),
      text: summary.peakToday
        ? clockTime(new Date(summary.peakToday.start), summary.timeZone)
        : '-',
    });
  }
  return states;
}
