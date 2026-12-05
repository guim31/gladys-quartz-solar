// -----------------------------------------------------------------------------
// The Open Quartz Solar Forecast API of Open Climate Fix.
//
//   POST https://open.quartz.solar/forecast/
//   { "site": { latitude, longitude, capacity_kwp, tilt, orientation },
//     "timestamp": "2026-12-04T23:00:00Z" }
//   -> { "timestamp": "2026-12-04T23:00:00",
//        "predictions": { "power_kw": { "2026-12-04T23:00:00": 0, ... } } }
//
// Public, no account nor key. The answer holds 192 values, one every 15
// minutes over 48 hours from `timestamp` (the moment of the request without
// it): the predicted AC power of the site, in kW, at that instant. The
// timestamps carry no zone: they are UTC ("Please use UTC timestamps
// throughout", API description).
// -----------------------------------------------------------------------------

export const API_URL = 'https://open.quartz.solar/forecast/';
export const SLOT_MS = 15 * 60 * 1000;
const TIMEOUT_MS = 60 * 1000;

/** A failed read, with a message safe to log (no address, no coordinates). */
export class QuartzError extends Error {
  /**
   * @param {string} message
   * @param {'network' | 'timeout' | 'http' | 'rejected' | 'invalid' | 'empty'} code
   */
  constructor(message, code) {
    super(message);
    this.name = 'QuartzError';
    this.code = code;
  }
}

/**
 * Coordinates rounded to 0.01° (about 1 km): the weather the model reads has a
 * coarser grid, and the exact home location never leaves Gladys.
 * @param {number} value
 */
export const roundCoordinate = (value) => Math.round(value * 100) / 100;

/**
 * The body of a request.
 * @param {{ latitude: number, longitude: number, capacityKwp: number,
 *   tilt: number, orientation: number }} site
 * @param {Date} from the first instant of the forecast (a quarter hour)
 */
export function requestBody(site, from) {
  return {
    site: {
      latitude: roundCoordinate(site.latitude),
      longitude: roundCoordinate(site.longitude),
      capacity_kwp: site.capacityKwp,
      tilt: site.tilt,
      orientation: site.orientation,
    },
    timestamp: from.toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
}

/**
 * The slots of an answer, sorted, on quarter hours.
 * @param {unknown} body
 * @returns {Array<{ start: number, kw: number }>} start in ms (UTC)
 */
export function parseForecast(body) {
  const values = body?.predictions?.power_kw;
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    throw new QuartzError('answer without predictions.power_kw', 'invalid');
  }
  const slots = new Map();
  for (const [stamp, kw] of Object.entries(values)) {
    // Naive timestamps are UTC; an explicit zone is honoured.
    const iso = /(Z|[+-]\d{2}:?\d{2})$/.test(stamp) ? stamp : `${stamp}Z`;
    const at = Date.parse(iso);
    if (!Number.isFinite(at) || typeof kw !== 'number' || !Number.isFinite(kw)) {
      continue;
    }
    // A request without timestamp answers at odd seconds: the slot it falls in.
    const start = Math.floor(at / SLOT_MS) * SLOT_MS;
    // The model can dip a hair under zero at night.
    slots.set(start, Math.max(0, kw));
  }
  if (slots.size === 0) {
    throw new QuartzError('empty forecast', 'empty');
  }
  return [...slots.entries()].sort(([a], [b]) => a - b).map(([start, kw]) => ({ start, kw }));
}

/**
 * Read the forecast of a site.
 * @param {Parameters<typeof requestBody>[0]} site
 * @param {Date} from
 * @param {{ fetch?: typeof fetch, timeoutMs?: number }} [options]
 */
export async function fetchForecast(site, from, { fetch = globalThis.fetch, timeoutMs } = {}) {
  let response;
  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(requestBody(site, from)),
      signal: AbortSignal.timeout(timeoutMs ?? TIMEOUT_MS),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new QuartzError('no answer within the time limit', 'timeout');
    }
    const code = err?.cause?.code ?? err?.code;
    throw new QuartzError(`API unreachable${code ? ` (${code})` : ''}`, 'network');
  }
  if (response.status === 422) {
    // Pydantic lists the fields it refused: their names, never their values.
    let fields = '';
    try {
      const detail = (await response.json())?.detail;
      if (Array.isArray(detail)) {
        fields = detail
          .map((item) => (Array.isArray(item?.loc) ? item.loc.at(-1) : null))
          .filter((name) => typeof name === 'string')
          .join(', ');
      }
    } catch {
      // No usable detail.
    }
    throw new QuartzError(`site refused by the API${fields ? ` (${fields})` : ''}`, 'rejected');
  }
  if (!response.ok) {
    throw new QuartzError(`HTTP ${response.status}`, 'http');
  }
  let body;
  try {
    body = await response.json();
  } catch {
    throw new QuartzError('answer is not JSON', 'invalid');
  }
  return parseForecast(body);
}
