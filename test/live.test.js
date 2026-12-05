// -----------------------------------------------------------------------------
// Against the real Quartz Solar API, on demand only (tests never touch the
// network otherwise): QUARTZ_LIVE=1 node --test test/live.test.js
// A public place (Toulouse, Capitole), never a home.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchForecast, SLOT_MS } from '../src/quartz.js';
import { summarize } from '../src/solar.js';
import { startOfDay } from '../src/time.js';

const live = process.env.QUARTZ_LIVE === '1';
const SITE = { latitude: 43.6045, longitude: 1.4442, capacityKwp: 3, tilt: 30, orientation: 180 };

test('the real API answers 48 hours from local midnight', { skip: !live }, async () => {
  const now = Date.now();
  const from = startOfDay(now, 'Europe/Paris');
  const slots = await fetchForecast(SITE, new Date(from));
  assert.equal(slots.length, 192);
  assert.equal(slots[0].start, from);
  assert.equal(slots.at(-1).start, from + 191 * SLOT_MS);
  const summary = summarize(slots, now, 'Europe/Paris');
  assert.ok(summary.energyTodayKwh > 0 && summary.energyTodayKwh < 3 * 16);
  assert.ok(summary.energyTomorrowKwh > 0);
  assert.notEqual(summary.peakToday, null);
});

test('the real API answers from the current quarter hour', { skip: !live }, async () => {
  const from = Math.floor(Date.now() / SLOT_MS) * SLOT_MS;
  const slots = await fetchForecast({ ...SITE, orientation: 90 }, new Date(from));
  assert.equal(slots[0].start, from);
  assert.ok(slots.every((slot) => slot.kw >= 0 && slot.kw < 3));
});

test('the real API refuses an impossible site, with the field name', { skip: !live }, async () => {
  await assert.rejects(fetchForecast({ ...SITE, tilt: 120 }, new Date()), {
    code: 'rejected',
    message: 'site refused by the API (tilt)',
  });
});
