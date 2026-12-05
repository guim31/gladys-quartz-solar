// -----------------------------------------------------------------------------
// The forecast the integration knows for one installation, and when to read
// it again.
//
// One request an hour at most per installation: Quartz is a non-profit public
// service, and the weather it reads (Open-Meteo) changes on that pace. After a
// failure, again after 5, 10, 20, 40 then 60 minutes. The last forecast read
// stays in use while the API is down: it covers 48 hours.
//
// A request covers 48 hours from the instant it names. The first one of a day
// starts at local midnight, so "today" is whole (its energy, its peak); the
// next ones start at the current quarter hour, and the quarter hours already
// past keep the last forecast made for them. Kept in /data (src/store.js):
// a restart does not lose today.
// -----------------------------------------------------------------------------

import { fetchForecast, roundCoordinate, SLOT_MS } from './quartz.js';
import { startOfDay } from './time.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
export const REFRESH_MS = HOUR;
const NEW_DAY_RETRY_MS = 15 * MINUTE;
const FAILURE_BACKOFF_MS = [5, 10, 20, 40, 60].map((minutes) => minutes * MINUTE);
/** Failed reads only turn the status red once the last success is this old. */
export const OUTAGE_MS = 3 * HOUR;
/** What is kept of the past: yesterday is enough to draw nothing wrong. */
const KEEP_PAST_MS = 48 * HOUR;

/**
 * The identity of what is asked: another site, another forecast.
 * @param {{ latitude: number, longitude: number, capacityKwp: number,
 *   tilt: number, orientation: number } | null} site
 */
export const siteKey = (site) =>
  site === null
    ? null
    : JSON.stringify([
        roundCoordinate(site.latitude),
        roundCoordinate(site.longitude),
        site.capacityKwp,
        site.tilt,
        site.orientation,
      ]);

/**
 * @param {object} options
 * @param {number} options.slot the installation slot (1 to 3)
 * @param {typeof fetch} [options.fetch]
 * @param {() => number} [options.now]
 * @param {string} options.timeZone
 */
export function createForecast({
  slot,
  fetch = globalThis.fetch,
  now = () => Date.now(),
  timeZone,
}) {
  let site = null;
  let key = null;
  /** @type {Map<number, number>} start (ms) -> kW */
  let values = new Map();
  let updatedAt = null;
  let lastSuccessAt = null;
  let lastAttemptAt = null;
  let failures = 0;
  let rejected = false;

  function prune() {
    const limit = now() - KEEP_PAST_MS;
    for (const start of values.keys()) {
      if (start < limit) {
        values.delete(start);
      }
    }
  }

  return {
    slot,

    get site() {
      return site;
    },
    get lastSuccessAt() {
      return lastSuccessAt;
    },
    get updatedAt() {
      return updatedAt;
    },

    /**
     * The site to forecast (null: no location). Another site forgets the
     * forecast of the previous one and reads at once.
     * @param {Parameters<typeof siteKey>[0]} next
     */
    setSite(next) {
      const nextKey = siteKey(next);
      site = next;
      if (nextKey !== key) {
        key = nextKey;
        values = new Map();
        updatedAt = null;
        lastAttemptAt = null;
        failures = 0;
      }
    },

    /** Failing for long enough to say so (a blip stays green). */
    outage() {
      return failures > 0 && (lastSuccessAt === null || now() - lastSuccessAt >= OUTAGE_MS);
    },

    /** Given up for now: refused by the API, or failing for hours. */
    givenUp() {
      return failures > 0 && (rejected || this.outage());
    },

    /** Today's first quarter hour is known: the next read starts now. */
    todayKnown() {
      return values.has(startOfDay(now(), timeZone));
    },

    /** Why a read is due now (for the debug log), or null. */
    dueReason() {
      if (site === null) {
        return null;
      }
      if (lastAttemptAt === null) {
        return 'first read';
      }
      const elapsed = now() - lastAttemptAt;
      if (failures > 0) {
        const wait = FAILURE_BACKOFF_MS[Math.min(failures, FAILURE_BACKOFF_MS.length) - 1];
        return elapsed >= wait ? `retry after ${failures} failure(s)` : null;
      }
      // An answer that misses midnight must not make every minute ask again.
      if (!this.todayKnown() && elapsed >= NEW_DAY_RETRY_MS) {
        return 'new day';
      }
      return elapsed >= REFRESH_MS ? 'hourly' : null;
    },

    /**
     * Read the API. Throws a QuartzError, the forecast in memory kept.
     * @returns {Promise<{ count: number, from: number }>}
     */
    async refresh() {
      if (site === null) {
        throw new Error('no location');
      }
      const asked = key;
      lastAttemptAt = now();
      const from = this.todayKnown()
        ? Math.floor(now() / SLOT_MS) * SLOT_MS
        : startOfDay(now(), timeZone);
      try {
        const slots = await fetchForecast(site, new Date(from), { fetch });
        if (asked !== key) {
          // The site changed during the request: this answer is for the old one.
          return { count: 0, from };
        }
        for (const { start, kw } of slots) {
          if (start >= from) {
            values.set(start, kw);
          }
        }
        prune();
        lastSuccessAt = now();
        updatedAt = now();
        failures = 0;
        rejected = false;
        return { count: slots.length, from };
      } catch (err) {
        failures += 1;
        rejected = err?.code === 'rejected';
        throw err;
      }
    },

    /** The known slots, sorted. */
    slots() {
      return [...values.entries()].sort(([a], [b]) => a - b).map(([start, kw]) => ({ start, kw }));
    },

    /** What src/store.js saves. */
    toJSON() {
      return {
        site_key: key,
        updated_at: updatedAt,
        last_success_at: lastSuccessAt,
        values: Object.fromEntries(values),
      };
    },

    /**
     * Take back a saved forecast, if it is for the current site.
     * @param {unknown} saved
     */
    restore(saved) {
      if (!saved || typeof saved !== 'object' || saved.site_key !== key || key === null) {
        return false;
      }
      const restored = new Map();
      for (const [start, kw] of Object.entries(saved.values ?? {})) {
        if (Number.isFinite(Number(start)) && Number.isFinite(kw)) {
          restored.set(Number(start), kw);
        }
      }
      values = restored;
      prune();
      updatedAt = Number.isFinite(saved.updated_at) ? saved.updated_at : null;
      lastSuccessAt = Number.isFinite(saved.last_success_at) ? saved.last_success_at : null;
      // Read again an hour after the saved read, not at once.
      lastAttemptAt = lastSuccessAt;
      return true;
    },
  };
}
