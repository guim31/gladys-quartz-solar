// -----------------------------------------------------------------------------
// What the integration computes from the quarter hours: energies, peak, runs
// above a threshold, the sunniest window, the days on the clock of Gladys.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseCapacity } from '../src/config.js';
import { parseForecast, SLOT_MS } from '../src/quartz.js';
import { findSunniestWindow } from '../src/scenes.js';
import { bestWindow, runFrom, summarize, sumSlots } from '../src/solar.js';
import { startOfDay, startOfNextDay } from '../src/time.js';
import { eventsForSlot } from '../src/triggers.js';
import { FIXTURES, TIME_ZONE } from './helpers/world.js';

const south = parseForecast(FIXTURES.south);
const east = parseForecast(FIXTURES.east);
const at = (iso) => Date.parse(iso);
const energy = (slots) => slots.reduce((sum, slot) => sum + slot.kw / 4, 0);

test('the energies of a real day add up', () => {
  const summary = summarize(south, at('2026-12-05T10:00:30Z'), TIME_ZONE);
  assert.equal(summary.today.length, 96);
  assert.equal(summary.tomorrow.length, 96);
  assert.equal(summary.energyTodayKwh, Math.round(energy(south.slice(0, 96)) * 100) / 100);
  assert.equal(summary.energyTomorrowKwh, Math.round(energy(south.slice(96)) * 100) / 100);
  // The rest of today: from 11:00:30, a bit under the energy from 11:00.
  const fromEleven = energy(
    south.filter((s) => s.start >= at('2026-12-05T10:00:00Z')).slice(0, 52),
  );
  assert.ok(
    summary.remainingTodayKwh < fromEleven && summary.remainingTodayKwh > fromEleven - 0.01,
  );
  assert.equal(summary.powerNowW, Math.round(south[44].kw * 1000));
  assert.equal(new Date(summary.peakToday.start).toISOString(), '2026-12-05T09:15:00.000Z');
});

test('half a day known: no energy of today, no peak, but the rest of today', () => {
  const afternoon = south.filter((slot) => slot.start >= at('2026-12-05T10:00:00Z'));
  const summary = summarize(afternoon, at('2026-12-05T10:00:30Z'), TIME_ZONE);
  assert.equal(summary.energyTodayKwh, null);
  assert.equal(summary.peakToday, null);
  assert.notEqual(summary.remainingTodayKwh, null);
  assert.notEqual(summary.powerNowW, null);
});

test('at night, the rest of today is 0 and the peak stays the one of the day', () => {
  const summary = summarize(south, at('2026-12-05T20:00:00Z'), TIME_ZONE);
  assert.equal(summary.remainingTodayKwh, 0);
  assert.equal(summary.powerNowW, 0);
  assert.ok(summary.peakToday.kw > 0.9);
});

test('a forecast that ends early has no energy of tomorrow', () => {
  const summary = summarize(south.slice(0, 150), at('2026-12-05T10:00:30Z'), TIME_ZONE);
  assert.equal(summary.energyTomorrowKwh, null);
});

test('the total of an east and a south installation', () => {
  const total = sumSlots([south, east]);
  assert.equal(total.length, 192);
  assert.ok(Math.abs(total[40].kw - (south[40].kw + east[40].kw)) < 1e-12);
  // A slot one of them misses counts as zero for it.
  const partial = sumSlots([south, east.slice(0, 10)]);
  assert.equal(partial[20].kw, south[20].kw);
});

test('the days follow the clock of Gladys, daylight saving included', () => {
  const paris = (iso) => new Date(startOfDay(at(iso), 'Europe/Paris')).toISOString();
  assert.equal(paris('2026-12-05T10:00:00Z'), '2026-12-04T23:00:00.000Z');
  assert.equal(paris('2026-07-01T10:00:00Z'), '2026-06-30T22:00:00.000Z');
  // 29 March 2026: 23 hours; 25 October 2026: 25 hours.
  const length = (iso) =>
    (startOfNextDay(at(iso), 'Europe/Paris') - startOfDay(at(iso), 'Europe/Paris')) / 3600000;
  assert.equal(length('2026-03-29T12:00:00Z'), 23);
  assert.equal(length('2026-10-25T12:00:00Z'), 25);
  assert.equal(
    new Date(startOfDay(at('2026-12-05T02:00:00Z'), 'America/New_York')).toISOString(),
    '2026-12-04T05:00:00.000Z',
  );
});

test('a 25-hour day ending the 48 hours early still has its tomorrow', () => {
  // From midnight on 24 October (Paris): 48 hours end one hour before the
  // end of 25 October, a night hour.
  const from = startOfDay(at('2026-10-24T12:00:00Z'), 'Europe/Paris');
  const slots = Array.from({ length: 192 }, (_, i) => ({ start: from + i * SLOT_MS, kw: 1 }));
  const summary = summarize(slots, at('2026-10-24T12:00:00Z'), 'Europe/Paris');
  assert.equal(summary.tomorrow.length, 96);
  assert.equal(summary.energyTomorrowKwh, 24);
});

test('a run above a threshold: its end, its length and its energy', () => {
  const index = south.findIndex((slot) => slot.kw >= 0.5);
  const run = runFrom(south, index, 0.5);
  assert.ok(run.minutes >= 60);
  assert.equal(run.end, south[index + run.minutes / 15].start);
  assert.equal(runFrom(south, 0, 0.5), null);
  // A hole in the series ends the run.
  const holed = south.filter((_, i) => i !== index + 2);
  assert.equal(runFrom(holed, index, 0.5).minutes, 30);
});

test('the trigger fires each threshold and duration the run satisfies', () => {
  const index = south.findIndex((slot) => slot.kw >= 0.5);
  const { events, runs } = eventsForSlot(south, south[index], TIME_ZONE);
  assert.ok(events.length > 0);
  for (const event of events) {
    assert.ok(Number(event.data.threshold) <= south[index].kw * 1000);
    assert.ok(event.data.minutes >= Number(event.data.duration));
    assert.match(event.data.end_time, /^\d{2}:\d{2}$/);
  }
  assert.ok(runs.length >= events.length);
  assert.deepEqual(eventsForSlot(south, south[0], TIME_ZONE).events, []);
});

test('the sunniest window: the best run of the length asked, in the time asked', () => {
  const window = bestWindow(south, at('2026-12-05T06:00:00Z'), at('2026-12-05T18:00:00Z'), 8);
  for (
    let start = at('2026-12-05T06:00:00Z');
    start + 8 * SLOT_MS <= at('2026-12-05T18:00:00Z');
    start += SLOT_MS
  ) {
    const other = energy(south.filter((s) => s.start >= start && s.start < start + 8 * SLOT_MS));
    assert.ok(other <= window.kwh + 0.006);
  }
  assert.equal(window.end - window.start, 2 * 3600 * 1000);
  // Nothing fits: null.
  assert.equal(bestWindow(south, at('2026-12-05T06:00:00Z'), at('2026-12-05T06:30:00Z'), 8), null);
});

test('the scene action: now, later, or no sun at all', () => {
  const morning = summarize(south, at('2026-12-05T06:00:00Z'), TIME_ZONE);
  const later = findSunniestWindow(morning, { hours: '2', within: '12' });
  assert.equal(later.outputs.starts_now, false);
  assert.ok(later.outputs.minutes_to_start > 0);
  assert.equal(later.outputs.start_date, '2026-12-05');
  const noon = summarize(south, at('2026-12-05T10:05:00Z'), TIME_ZONE);
  const now = findSunniestWindow(noon, { hours: '0.5', within: '6' });
  assert.ok(now.outputs.energy > 0);
  const night = summarize(south, at('2026-12-05T17:00:00Z'), TIME_ZONE);
  assert.deepEqual(findSunniestWindow(night, { hours: '1', within: '6' }), { none: true });
  assert.deepEqual(findSunniestWindow(night, { hours: '7', within: '6' }), { invalid: 'hours' });
  assert.deepEqual(findSunniestWindow(night, { hours: '1' }), { invalid: 'within' });
});

test('the configuration: decimal peak powers, empty slots, angles in range', () => {
  assert.equal(parseCapacity('3,5'), 3.5);
  assert.equal(parseCapacity(' 6 kWp'), 6);
  assert.equal(parseCapacity(''), null);
  assert.ok(Number.isNaN(parseCapacity('three')));
  assert.ok(Number.isNaN(parseCapacity('0')));
  const config = normalizeConfig({
    capacity_1: '3,5',
    tilt_1: 120,
    orientation_1: '90',
    house_1: 'home',
    capacity_2: '',
    capacity_3: 'abc',
    language: 'xx',
  });
  assert.equal(config.language, 'fr');
  assert.deepEqual(config.installations, [
    { slot: 1, capacityKwp: 3.5, tilt: 90, orientation: 90, house: 'home' },
  ]);
  assert.deepEqual(config.invalid, [3]);
  assert.deepEqual(normalizeConfig(null).installations, []);
});

test('one quarter hour under the threshold does not split a run, two do', () => {
  const start = Date.parse('2026-06-01T08:00:00Z');
  const slots = [1, 1, 0.2, 1, 1, 0.2, 0.2, 1].map((kw, i) => ({ start: start + i * SLOT_MS, kw }));
  assert.equal(runFrom(slots, 0, 0.5).minutes, 75);
  assert.equal(runFrom(slots, 7, 0.5).minutes, 15);
});
