// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys, from the `config_schema` of
// `gladys-assistant-integration.json`. This module provides the defaults and
// normalizes the received object, so the rest of the code never deals with
// `undefined` or with unknown values.
//
// Up to three installations (a south roof, an east-west pair, a carport...),
// each one a slot with its own keys (`capacity_1`, `tilt_1`...): the keys are
// stored by Gladys and are forever. A slot whose peak power is empty is off.
// The location comes from a house of Gladys (`house_N`, empty = the first
// house with a location), never typed in the integration.
// -----------------------------------------------------------------------------

/** The languages every text carries, in this order. */
export const LANGUAGES = ['en', 'fr', 'de', 'es'];

/** The installation slots of the configuration. */
export const SLOTS = [1, 2, 3];

// The bounds the API accepts (OpenAPI schema of open.quartz.solar).
export const TILT = { min: 0, max: 90 };
export const ORIENTATION = { min: 0, max: 360 };
// kWp: a balcony kit to a large farm roof; the API only asks for more than 0.
export const CAPACITY = { min: 0.05, max: 10000 };

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest (test/manifest.test.js checks it). The
// `house_N` selects have none: a dynamic select takes no default.
export const DEFAULT_CONFIG = {
  // Language of the feature names and of the texts the container writes
  // (a device integration is not told the user's language).
  language: 'fr',
  ...Object.fromEntries(
    SLOTS.flatMap((slot) => [
      [`capacity_${slot}`, ''],
      // The API defaults: 35° and south.
      [`tilt_${slot}`, 35],
      [`orientation_${slot}`, 180],
    ]),
  ),
};

/** The keys of the house selects, one per slot. */
export const HOUSE_KEYS = SLOTS.map((slot) => `house_${slot}`);

/**
 * "3.5", "3,5", " 6 " -> a number of kWp; null when empty; NaN when not a
 * peak power.
 * @param {unknown} raw
 */
export function parseCapacity(raw) {
  if (typeof raw === 'number') {
    raw = String(raw);
  }
  if (typeof raw !== 'string' || raw.trim() === '') {
    return null;
  }
  const text = raw
    .trim()
    .replace(',', '.')
    .replace(/\s*kwp?$/i, '');
  if (!/^\d+(\.\d+)?$/.test(text)) {
    return NaN;
  }
  const value = Number(text);
  return value >= CAPACITY.min && value <= CAPACITY.max ? value : NaN;
}

/**
 * @param {unknown} raw
 * @param {{ min: number, max: number }} bounds
 * @param {number} fallback
 */
function angle(raw, { min, max }, fallback) {
  const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} [raw] config returned by the SDK
 * @returns {{
 *   language: string,
 *   installations: Array<{ slot: number, capacityKwp: number, tilt: number,
 *     orientation: number, house: string | null }>,
 *   invalid: number[],
 * }} `invalid`: the slots whose peak power could not be read
 */
export function normalizeConfig(raw = {}) {
  raw = raw && typeof raw === 'object' ? raw : {};
  const language = LANGUAGES.includes(String(raw.language)) ? String(raw.language) : 'fr';
  const installations = [];
  const invalid = [];
  for (const slot of SLOTS) {
    const capacityKwp = parseCapacity(raw[`capacity_${slot}`]);
    if (capacityKwp === null) {
      continue;
    }
    if (Number.isNaN(capacityKwp)) {
      invalid.push(slot);
      continue;
    }
    const house = raw[`house_${slot}`];
    installations.push({
      slot,
      capacityKwp,
      tilt: angle(raw[`tilt_${slot}`], TILT, DEFAULT_CONFIG[`tilt_${slot}`]),
      orientation: angle(
        raw[`orientation_${slot}`],
        ORIENTATION,
        DEFAULT_CONFIG[`orientation_${slot}`],
      ),
      house: typeof house === 'string' && house !== '' ? house : null,
    });
  }
  return { language, installations, invalid };
}
