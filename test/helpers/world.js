// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys (with a located house), a fake
// Quartz Solar API serving real answers of 5 December 2026, a settable clock
// and a temporary /data, with the integration wired on top through createApp —
// the very wiring index.js uses.
// -----------------------------------------------------------------------------

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../../src/app.js';

// The integration logs its lifecycle; keep the test output readable
// (LOG_LEVEL is read on every log call). LOG_LEVEL=debug npm test shows them.
process.env.LOG_LEVEL ??= 'silent';

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/api/${name}`, import.meta.url), 'utf8'));

export const FIXTURES = {
  // Read on 5 December 2026 for a public place of Toulouse (43.60, 1.44),
  // from local midnight (23:00 UTC the day before): 192 quarter hours.
  south: fixture('south-3kwp-from-midnight.json'),
  // The same site asked from 09:00 UTC: a later forecast, a bit different.
  southLater: fixture('south-3kwp-from-0900.json'),
  // 2 kWp facing east, 20°, from local midnight.
  east: fixture('east-2kwp-from-midnight.json'),
  // A negative peak power: what the API answers (HTTP 422).
  refused: fixture('refused-422.json'),
};

export const TIME_ZONE = 'Europe/Paris';
/** 5 December 2026, 11:00:30 in Toulouse (CET, UTC+1). */
export const AT = '2026-12-05T10:00:30Z';
const BASE = Date.parse('2026-12-04T23:00:00Z');
const SPAN = 48 * 60 * 60 * 1000;
const SLOT = 15 * 60 * 1000;

export const HOUSE = {
  id: 'b7e4f3c2-0000-4000-8000-000000000001',
  name: 'Home',
  selector: 'home',
  latitude: 43.6047,
  longitude: 1.4442,
};

/** The power of a fixture at `ms`, the 48 hours of the fixture repeating. */
function valueAt(body, ms) {
  const values = body.predictions.power_kw;
  const offset = (((ms - BASE) % SPAN) + SPAN) % SPAN;
  const key = new Date(BASE + offset).toISOString().slice(0, 19);
  return values[key] ?? 0;
}

/**
 * A fake API: answers 192 quarter hours from the asked timestamp, out of the
 * real fixtures (east-facing sites get the east one), in proportion of the
 * peak power. `api.down` makes every
 * request fail like an unreachable host, `api.status` sets an error status,
 * `api.body` overrides the answer.
 */
export function createFakeApi() {
  const api = {
    down: false,
    status: 200,
    body: null,
    requests: [],
    async fetch(url, init) {
      const body = JSON.parse(init.body);
      api.requests.push({ url: String(url), method: init.method, body });
      if (api.down) {
        throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
      }
      if (api.status === 422) {
        return Response.json(FIXTURES.refused, { status: 422 });
      }
      if (api.status !== 200) {
        return new Response('<html>Bad gateway</html>', { status: api.status });
      }
      if (api.body !== null) {
        return Response.json(api.body);
      }
      const east = body.site.orientation < 135;
      const source = east ? FIXTURES.east : FIXTURES.south;
      // The fixtures are 2 and 3 kWp: other sites in proportion.
      const scale = body.site.capacity_kwp / (east ? 2 : 3);
      const from = Date.parse(body.timestamp);
      const power = {};
      for (let i = 0; i < 192; i += 1) {
        const at = from + i * SLOT;
        power[new Date(at).toISOString().slice(0, 19)] = valueAt(source, at) * scale;
      }
      return Response.json({
        timestamp: new Date(from).toISOString().slice(0, 19),
        predictions: { power_kw: power },
      });
    },
  };
  return api;
}

/** A clock the test moves by hand. */
export function createClock(iso = AT) {
  let current = new Date(iso).getTime();
  return {
    now: () => current,
    set(next) {
      current = new Date(next).getTime();
    },
    advance(ms) {
      current += ms;
    },
  };
}

/** The config of one south-facing 3 kWp installation. */
export const SOUTH = { capacity_1: '3', tilt_1: 30, orientation_1: 180 };

/**
 * @param {object} [options]
 * @param {object} [options.config] raw integration config
 * @param {boolean} [options.created] the user already added the devices
 * @param {Array<object>} [options.houses]
 * @param {string} [options.at] the clock, ISO
 * @param {boolean} [options.connect]
 * @param {string} [options.dataDir]
 * @param {(api: ReturnType<typeof createFakeApi>) => void} [options.prepare]
 */
export async function createWorld({
  config = SOUTH,
  created = true,
  houses = [HOUSE],
  at = AT,
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-quartz-solar-')),
  prepare,
} = {}) {
  const api = createFakeApi();
  prepare?.(api);
  const clock = createClock(at);
  const gladys = createFakeGladys({ config, houses });
  const app = createApp(gladys, {
    fetch: api.fetch,
    now: clock.now,
    timers: false,
    dataDir,
    timeZone: TIME_ZONE,
  });
  const world = { gladys, api, clock, app, dataDir };
  if (created) {
    // The devices as the user added them, before the integration connects.
    const { buildDevice } = await import('../../src/device.js');
    const { normalizeConfig } = await import('../../src/config.js');
    const normalized = normalizeConfig(config);
    gladys.fake.devices = normalized.installations.map((installation) =>
      buildDevice(gladys, installation, normalized),
    );
  }
  if (connect) {
    await gladys.connect();
  }
  return world;
}

/** External id of a feature of an installation. */
export const featureId = (gladys, key, slot = 1) =>
  gladys.externalIds('installation', `pv${slot}`).feature(key);

/** The last state of a feature: a number, or the text of a text feature. */
export function last(gladys, key, slot = 1) {
  const id = featureId(gladys, key, slot);
  const states = gladys.fake.states.filter((s) => s.device_feature_external_id === id);
  const state = states.at(-1);
  return state === undefined ? undefined : (state.text ?? state.state);
}

/** Run the minute cycle for `minutes` minutes. */
export async function runMinutes(world, minutes) {
  for (let i = 0; i < minutes; i += 1) {
    world.clock.advance(60 * 1000);
    await world.app.cycle();
  }
}
