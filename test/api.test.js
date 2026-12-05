// -----------------------------------------------------------------------------
// The client of the Quartz Solar API, on real answers (test/fixtures/api,
// read on 5 December 2026) and on the failures it must survive.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { API_URL, fetchForecast, parseForecast, requestBody, SLOT_MS } from '../src/quartz.js';
import { FIXTURES } from './helpers/world.js';

const SITE = { latitude: 43.6047, longitude: 1.4442, capacityKwp: 3, tilt: 30, orientation: 180 };
const FROM = new Date('2026-12-04T23:00:00Z');

/** A fetch answering once with `response` (or throwing it), recording the call. */
function fakeFetch(response) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (response instanceof Error) {
      throw response;
    }
    return typeof response === 'function' ? response() : response;
  };
  return { fetch, calls };
}

test('the request: POST, the site rounded to about 1 km, a UTC timestamp', async () => {
  const { fetch, calls } = fakeFetch(Response.json(FIXTURES.south));
  await fetchForecast(SITE, FROM, { fetch });
  assert.equal(calls[0].url, API_URL);
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    site: { latitude: 43.6, longitude: 1.44, capacity_kwp: 3, tilt: 30, orientation: 180 },
    timestamp: '2026-12-04T23:00:00Z',
  });
  assert.deepEqual(requestBody({ ...SITE, latitude: -33.86882 }, FROM).site.latitude, -33.87);
});

test('a real answer: 192 quarter hours over 48 hours, UTC, never negative', () => {
  const slots = parseForecast(FIXTURES.south);
  assert.equal(slots.length, 192);
  assert.equal(slots[0].start, FROM.getTime());
  assert.equal(slots.at(-1).start, FROM.getTime() + 191 * SLOT_MS);
  for (let i = 1; i < slots.length; i += 1) {
    assert.equal(slots[i].start - slots[i - 1].start, SLOT_MS);
  }
  assert.ok(slots.every((slot) => slot.kw >= 0));
  // A December day in Toulouse: night until about 08:00 local, the peak
  // around 10:15 local (09:15 UTC), under the 3 kWp of the site.
  const peak = slots.reduce((best, slot) => (slot.kw > best.kw ? slot : best));
  assert.equal(new Date(peak.start).toISOString(), '2026-12-05T09:15:00.000Z');
  assert.ok(peak.kw > 0.9 && peak.kw < 3);
  assert.equal(slots[0].kw, 0);
});

test('an answer without timestamp in the request: odd seconds land on their quarter hour', () => {
  const slots = parseForecast({
    timestamp: '2026-12-05T08:51:50',
    predictions: {
      power_kw: {
        '2026-12-05T08:51:50.847553': 0.82,
        '2026-12-05T09:06:50.847553': 0.93,
        '2026-12-05T09:21:50.847553': -0.001,
      },
    },
  });
  assert.deepEqual(
    slots.map((slot) => [new Date(slot.start).toISOString(), slot.kw]),
    [
      ['2026-12-05T08:45:00.000Z', 0.82],
      ['2026-12-05T09:00:00.000Z', 0.93],
      ['2026-12-05T09:15:00.000Z', 0],
    ],
  );
});

test('an empty or malformed answer is an error, not a day without sun', async () => {
  assert.throws(() => parseForecast({ predictions: { power_kw: {} } }), { code: 'empty' });
  assert.throws(() => parseForecast({ predictions: { power_kw: { x: 'y' } } }), {
    code: 'empty',
  });
  assert.throws(() => parseForecast({ detail: 'Not Found' }), { code: 'invalid' });
  assert.throws(() => parseForecast(null), { code: 'invalid' });
  const { fetch } = fakeFetch(() => new Response('<html>oops</html>', { status: 200 }));
  await assert.rejects(fetchForecast(SITE, FROM, { fetch }), { code: 'invalid' });
});

test('a site the API refuses (422): the names of the fields, never their values', async () => {
  const { fetch } = fakeFetch(() => Response.json(FIXTURES.refused, { status: 422 }));
  await assert.rejects(fetchForecast(SITE, FROM, { fetch }), {
    code: 'rejected',
    message: 'site refused by the API (capacity_kwp)',
  });
});

test('an outage: unreachable host, server error, timeout', async () => {
  const down = fakeFetch(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }));
  await assert.rejects(fetchForecast(SITE, FROM, { fetch: down.fetch }), {
    code: 'network',
    message: 'API unreachable (ECONNREFUSED)',
  });
  const error = fakeFetch(() => new Response('Bad gateway', { status: 502 }));
  await assert.rejects(fetchForecast(SITE, FROM, { fetch: error.fetch }), {
    code: 'http',
    message: 'HTTP 502',
  });
  // AbortSignal.timeout does not keep the event loop alive (Node 22 ends the
  // test while it waits): a referenced timer does, until the abort.
  const slow = async (url, init) =>
    new Promise((resolve, reject) => {
      const alive = setTimeout(() => {}, 5000);
      init.signal.addEventListener('abort', () => {
        clearTimeout(alive);
        reject(init.signal.reason);
      });
    });
  await assert.rejects(fetchForecast(SITE, FROM, { fetch: slow, timeoutMs: 20 }), {
    code: 'timeout',
  });
});
