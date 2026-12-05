// -----------------------------------------------------------------------------
// The integration end to end, against the SDK's fake Gladys and a fake Quartz
// Solar API serving real answers: the refresh policy, what survives a
// restart, the status, the trigger, the actions and the widget.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createApp } from '../src/app.js';
import { normalizeConfig } from '../src/config.js';
import { buildDevice, FEATURE } from '../src/device.js';
import { TEXT } from '../src/i18n.js';
import {
  createFakeApi,
  createWorld,
  FIXTURES,
  HOUSE,
  last,
  runMinutes,
  SOUTH,
  TIME_ZONE,
} from './helpers/world.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const timestamps = (world) => world.api.requests.map((request) => request.body.timestamp);

test('the first read starts at local midnight, the next ones hourly from now', async () => {
  const world = await createWorld();
  assert.deepEqual(timestamps(world), ['2026-12-04T23:00:00Z']);
  assert.equal(last(world.gladys, FEATURE.ENERGY_TODAY), 4.31);
  assert.equal(last(world.gladys, FEATURE.PEAK_TIME_TODAY), '10:15');
  await runMinutes(world, 59);
  assert.equal(world.api.requests.length, 1, 'nothing within the hour');
  await runMinutes(world, 1);
  assert.deepEqual(timestamps(world).slice(1), ['2026-12-05T11:00:00Z']);
  // The morning keeps the forecast made for it: today stays whole.
  assert.notEqual(last(world.gladys, FEATURE.ENERGY_TODAY), undefined);
  assert.equal(last(world.gladys, FEATURE.PEAK_TIME_TODAY), '10:15');
});

test('a day goes by: one request an hour, and the new day is complete', async () => {
  const world = await createWorld();
  await runMinutes(world, 24 * 60);
  assert.ok(world.api.requests.length <= 26, `${world.api.requests.length} requests`);
  // After midnight the next read starts from now (00:00 local is 23:00 UTC):
  // the day began in a forecast read the evening before.
  assert.ok(
    timestamps(world)
      .slice(1)
      .every((stamp) => stamp.endsWith(':00Z')),
  );
  assert.equal(timestamps(world).filter((stamp) => stamp === '2026-12-05T23:00:00Z').length, 1);
  assert.notEqual(last(world.gladys, FEATURE.ENERGY_TODAY), undefined);
  assert.ok(last(world.gladys, FEATURE.ENERGY_TOMORROW) > 0);
});

test('a restart keeps the forecast: no request at once, today still known', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'gladys-quartz-solar-'));
  const first = await createWorld({ dataDir });
  first.app.stop();
  const second = await createWorld({ dataDir, at: '2026-12-05T10:20:30Z' });
  assert.equal(second.api.requests.length, 0);
  assert.equal(last(second.gladys, FEATURE.ENERGY_TODAY), 4.31);
  await runMinutes(second, 45);
  assert.equal(second.api.requests.length, 1, 'an hour after the saved read');
});

test('another tilt is another forecast: read at once, from midnight', async () => {
  const world = await createWorld();
  await runMinutes(world, 5);
  await world.gladys.fake.configUpdated({ ...SOUTH, tilt_1: 45 });
  assert.deepEqual(timestamps(world), ['2026-12-04T23:00:00Z', '2026-12-04T23:00:00Z']);
  assert.equal(world.api.requests[1].body.site.tilt, 45);
});

test('two installations: one device each, one request each, the widget adds them up', async () => {
  const config = { ...SOUTH, capacity_2: '2', tilt_2: 20, orientation_2: 90 };
  const world = await createWorld({ config });
  assert.equal(world.gladys.fake.discoveredDevices.length, 2);
  assert.equal(world.api.requests.length, 2);
  const south = last(world.gladys, FEATURE.ENERGY_TODAY, 1);
  const east = last(world.gladys, FEATURE.ENERGY_TODAY, 2);
  const ack = await world.gladys.fake.widgetGet('forecast', { language: 'en' });
  const today = ack.data.content.components.find((c) => c.label === 'Today');
  assert.ok(Math.abs(today.value - (south + east)) <= 0.011, `${today.value}`);
});

test('the status says what is missing', async () => {
  const status = async (options) => {
    const { gladys } = await createWorld(options);
    return gladys.fake.connectionStatus;
  };
  assert.deepEqual(await status({}), { connected: true });
  assert.deepEqual(await status({ config: {} }), {
    connected: false,
    message: TEXT.noInstallation,
  });
  assert.deepEqual(await status({ config: { capacity_1: 'big' } }), {
    connected: false,
    message: TEXT.invalidCapacity,
  });
  assert.deepEqual(await status({ houses: [{ ...HOUSE, latitude: null, longitude: null }] }), {
    connected: false,
    message: TEXT.noLocation,
  });
  // A house picked by the user: that one, not the first one.
  const other = { ...HOUSE, selector: 'cottage', latitude: 48.1, longitude: -1.68 };
  const world = await createWorld({
    config: { ...SOUTH, house_1: 'cottage' },
    houses: [HOUSE, other],
  });
  assert.equal(world.api.requests[0].body.site.latitude, 48.1);
  assert.deepEqual(
    (await status({ config: { ...SOUTH, house_1: 'gone' } })).message,
    TEXT.noLocation,
  );
});

test('an outage turns the status red after 3 hours, the last forecast in use', async () => {
  const world = await createWorld();
  world.api.down = true;
  await runMinutes(world, 2 * 60);
  assert.deepEqual(world.gladys.fake.connectionStatus, { connected: true });
  await runMinutes(world, 2 * 60);
  assert.deepEqual(world.gladys.fake.connectionStatus, {
    connected: false,
    message: TEXT.unreachable,
  });
  // The forecast in memory still feeds the device.
  assert.ok(last(world.gladys, FEATURE.POWER_NOW) > 0, 'at 15:00, from the forecast in memory');
  assert.ok(world.api.requests.length <= 9, 'backing off');
  world.api.down = false;
  await runMinutes(world, 60);
  assert.deepEqual(world.gladys.fake.connectionStatus, { connected: true });
});

test('the trigger fires once per sunny run, and not again after a restart', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'gladys-quartz-solar-'));
  const world = await createWorld({ dataDir, at: '2026-12-05T05:00:30Z' });
  // When each choice fired, and until when its run was announced.
  const fired = new Map();
  let seen = 0;
  for (let i = 0; i < 6 * 60; i += 1) {
    await runMinutes(world, 1);
    for (const event of world.gladys.fake.sceneEvents.slice(seen)) {
      const id = `${event.data.threshold}:${event.data.duration}`;
      const local = new Date(world.clock.now() + HOUR).toISOString().slice(11, 16);
      const previous = fired.get(id);
      // A new event for a choice only after the run it announced ended.
      assert.ok(!previous || local >= previous, `${id} again at ${local}, run until ${previous}`);
      fired.set(id, event.data.end_time);
    }
    seen = world.gladys.fake.sceneEvents.length;
  }
  const events = world.gladys.fake.sceneEvents;
  assert.ok(fired.size > 5);
  const kw = events.find((e) => e.data.threshold === '500' && e.data.duration === '60');
  assert.ok(kw, 'a 500 W run of an hour on a December day');
  assert.ok(kw.data.power >= 500);
  assert.ok(kw.data.minutes >= 60);
  world.app.stop();
  // Restarted in the middle of the run: silent.
  const again = await createWorld({ dataDir, at: '2026-12-05T11:00:30Z' });
  await runMinutes(again, 60);
  assert.deepEqual(again.gladys.fake.sceneEvents, []);
});

test('no scene event for a quarter hour that began too long ago', async () => {
  const world = await createWorld({ at: '2026-12-05T10:12:00Z' });
  assert.deepEqual(world.gladys.fake.sceneEvents, []);
});

test('the refresh action: green with the energies, red when it fails', async () => {
  const world = await createWorld();
  const ok = await world.gladys.fake.action('refresh');
  assert.equal(ok.success, true);
  assert.match(ok.data.message.fr, /4,3 kWh aujourd'hui/);
  world.clock.advance(11 * MINUTE);
  world.api.down = true;
  const down = await world.gladys.fake.action('refresh');
  assert.equal(down.success, false);
  assert.match(down.error.fr, /La prévision n'a pas pu être lue \(API unreachable/);
  const empty = await createWorld({ config: {} });
  const none = await empty.gladys.fake.action('refresh');
  assert.equal(none.success, false);
  assert.equal(none.error.fr, TEXT.noInstallation.fr);
  const unlocated = await createWorld({ houses: [] });
  const nowhere = await unlocated.gladys.fake.action('refresh');
  assert.equal(nowhere.success, false);
  assert.equal(nowhere.error.fr, TEXT.noLocation.fr);
});

test('the refresh action does not hammer the API', async () => {
  const world = await createWorld();
  await world.gladys.fake.action('refresh');
  await world.gladys.fake.action('refresh');
  assert.equal(world.api.requests.length, 1, 'read 30 s ago: answered from memory');
  world.clock.advance(10 * MINUTE);
  await world.gladys.fake.action('refresh');
  assert.equal(world.api.requests.length, 2);
});

test('the scene action: green with a window, red at night or without forecast', async () => {
  const world = await createWorld();
  const ok = await world.gladys.fake.sceneAction('find_sunniest_window', {
    hours: '2',
    within: '12',
  });
  assert.equal(ok.success, true);
  assert.equal(ok.data.outputs.starts_now, true);
  assert.equal(ok.data.outputs.start_time, '11:00');
  world.clock.set('2026-12-05T17:00:00Z');
  const night = await world.gladys.fake.sceneAction('find_sunniest_window', {
    hours: '1',
    within: '6',
  });
  assert.equal(night.success, false);
  assert.match(night.error.fr, /Aucune production solaire prévue dans les 6 prochaines heures/);
  const invalid = await world.gladys.fake.sceneAction('find_sunniest_window', { hours: '9' });
  assert.equal(invalid.success, false);
  assert.ok(invalid.error.fr);
  const down = await createWorld({ prepare: (api) => (api.down = true) });
  const unknown = await down.gladys.fake.sceneAction('find_sunniest_window', {
    hours: '1',
    within: '6',
  });
  assert.equal(unknown.success, false);
  assert.ok(unknown.error.fr.startsWith('Aucune prévision solaire connue'));
});

test('an added device receives every state at once, and the widget a refresh', async () => {
  const world = await createWorld({ created: false });
  assert.deepEqual(world.gladys.fake.states, [], 'nothing for a device not added');
  const [device] = world.gladys.fake.discoveredDevices;
  const refreshes = world.gladys.fake.widgetRefreshes.length;
  await world.gladys.fake.deviceCreated(device);
  assert.equal(world.gladys.fake.states.length, device.features.length);
  assert.ok(world.gladys.fake.widgetRefreshes.length > refreshes);
});

test('the widget fits the core budget in every case', async () => {
  const cases = [
    await createWorld(),
    await createWorld({ at: '2026-12-05T20:00:00Z' }),
    await createWorld({ config: {} }),
    await createWorld({ prepare: (api) => (api.down = true) }),
    await createWorld({ houses: [] }),
  ];
  for (const world of cases) {
    for (const settings of [
      {},
      { days: '2' },
      { show_tiles: false, show_status: false },
      { days: '9' },
    ]) {
      for (const language of ['en', 'fr', 'de', 'es', 'it']) {
        const ack = await world.gladys.fake.widgetGet('forecast', { language, settings });
        assert.equal(ack.success, true);
        const content = ack.data.content;
        validateWidgetContent(content);
        assert.ok(content.components.length <= 8);
        assert.ok(content.components.filter((c) => c.type === 'text').length <= 2);
        for (const item of content.components.find((c) => c.type === 'status')?.items ?? []) {
          assert.ok(String(item.value).length <= 40, item.value);
        }
      }
    }
  }
  const [world] = cases;
  const two = await world.gladys.fake.widgetGet('forecast', { settings: { days: '2' } });
  const chart = two.data.content.components.find((c) => c.type === 'chart');
  assert.equal(chart.series[0].points.length, 192);
  assert.equal(chart.annotations.length, 2);
});

test("the container's own timer runs the cycles, without the core's onPoll", async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date('2026-12-05T10:58:00Z') });
  const api = createFakeApi();
  const gladys = createFakeGladys({ config: SOUTH, houses: [HOUSE] });
  const config = normalizeConfig(SOUTH);
  gladys.fake.devices = [buildDevice(gladys, config.installations[0], config)];
  t.mock.method(gladys, 'onPoll', () => {});
  const app = createApp(gladys, {
    fetch: api.fetch,
    dataDir: mkdtempSync(join(tmpdir(), 'gladys-quartz-solar-')),
    timeZone: TIME_ZONE,
  });
  await gladys.connect();
  const before = last(gladys, FEATURE.POWER_NOW);
  for (let i = 0; i < 3; i += 1) {
    t.mock.timers.tick(MINUTE);
    for (let j = 0; j < 20; j += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
  // 12:00 local: another quarter hour, another power.
  assert.notEqual(last(gladys, FEATURE.POWER_NOW), before);
  assert.equal(gladys.onPoll.mock.callCount(), 1, 'replaced by a mock: the core could not call it');
  app.stop();
});

test("the core's onPoll runs a cycle only when the timer missed one", async () => {
  const world = await createWorld();
  const device = world.gladys.fake.discoveredDevices[0];
  const states = world.gladys.fake.states.length;
  world.clock.advance(30 * 1000);
  await world.gladys.fake.poll(device);
  assert.equal(world.gladys.fake.states.length, states);
  world.clock.advance(HOUR);
  await world.gladys.fake.poll(device);
  assert.ok(world.gladys.fake.states.length > states);
});

test('an answer that misses midnight is not asked again every minute', async () => {
  const world = await createWorld({
    prepare: (api) => {
      const fetch = api.fetch;
      // The API drops the first quarter hour asked.
      api.fetch = async (url, init) => {
        const response = await fetch(url, init);
        const body = await response.json();
        const [first] = Object.keys(body.predictions.power_kw);
        delete body.predictions.power_kw[first];
        return Response.json(body);
      };
    },
  });
  await runMinutes(world, 60);
  assert.ok(world.api.requests.length <= 5, `${world.api.requests.length} requests`);
});

test('a forced read failing on one installation still saves and publishes the others', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'gladys-quartz-solar-'));
  const config = { ...SOUTH, capacity_2: '2', tilt_2: 20, orientation_2: 90 };
  let eastDown = false;
  const world = await createWorld({
    config,
    dataDir,
    prepare: (api) => {
      const fetch = api.fetch;
      api.fetch = async (url, init) => {
        if (eastDown && JSON.parse(init.body).site.orientation === 90) {
          throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
        }
        return fetch(url, init);
      };
    },
  });
  world.clock.advance(20 * MINUTE);
  eastDown = true;
  const ack = await world.gladys.fake.action('refresh');
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /ECONNRESET/);
  const saved = JSON.parse(readFileSync(join(dataDir, 'forecasts.json'), 'utf8'));
  assert.equal(saved.forecasts['1'].updated_at, world.clock.now(), 'installation 1 saved');
});

test('the widget says when no house has a location', async () => {
  const world = await createWorld({ houses: [] });
  const ack = await world.gladys.fake.widgetGet('forecast', { language: 'fr' });
  assert.equal(ack.data.content.components[0].text, TEXT.noLocation.fr);
});

test('an installation the API refuses does not block the scenes of the others', async () => {
  const config = { ...SOUTH, capacity_2: '2', tilt_2: 20, orientation_2: 90 };
  const world = await createWorld({
    config,
    prepare: (api) => {
      const fetch = api.fetch;
      api.fetch = async (url, init) =>
        JSON.parse(init.body).site.orientation === 90
          ? Response.json(FIXTURES.refused, { status: 422 })
          : fetch(url, init);
    },
  });
  const ack = await world.gladys.fake.sceneAction('find_sunniest_window', {
    hours: '2',
    within: '12',
  });
  assert.equal(ack.success, true, ack.error?.en);
  assert.equal(world.gladys.fake.connectionStatus.connected, false);
});
