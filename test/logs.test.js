// -----------------------------------------------------------------------------
// Quiet logs: nothing at info for a normal cycle, a repeated failure written
// once (and its recovery once), and nothing secret in them.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from './helpers/world.js';

/** Capture what the SDK logger writes (console.log / console.error). */
function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const lines = [];
  const record = (...args) => lines.push(args.map(String).join(' '));
  t.mock.method(console, 'log', record);
  t.mock.method(console, 'error', record);
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  return lines;
}

const MINUTE = 60 * 1000;

test('a day of normal cycles writes nothing at info', async (t) => {
  const world = await createWorld({ at: '2026-12-05T05:00:30Z' });
  const lines = captureLogs(t);
  for (let i = 0; i < 24 * 60; i += 1) {
    world.clock.advance(MINUTE);
    await world.app.cycle();
  }
  await world.gladys.fake.widgetGet('forecast');
  await world.gladys.fake.poll(world.gladys.fake.discoveredDevices[0]);
  assert.ok(world.api.requests.length >= 24, 'the forecast was read all day');
  assert.ok(world.api.requests.length <= 26, 'once an hour');
  assert.ok(world.gladys.fake.sceneEvents.length > 0, 'and the trigger fired');
  assert.deepEqual(lines, []);
});

test('the startup says the API answers, once', async (t) => {
  const lines = captureLogs(t);
  await createWorld();
  assert.equal(lines.length, 1);
  assert.match(
    lines[0],
    /\[INFO\] \[quartz-solar\] Quartz Solar API reachable: installation 1, 192 quarter hours/,
  );
});

test('an outage is one warning, its end one info line', async (t) => {
  const world = await createWorld();
  const lines = captureLogs(t);
  world.api.down = true;
  for (let i = 0; i < 6 * 60; i += 1) {
    world.clock.advance(MINUTE);
    await world.app.cycle();
  }
  world.api.down = false;
  for (let i = 0; i < 60; i += 1) {
    world.clock.advance(MINUTE);
    await world.app.cycle();
  }
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.match(
    lines[0],
    /\[WARN\].*Forecast of installation 1 not read \(API unreachable \(ENOTFOUND\)\)/,
  );
  assert.match(lines[1], /\[INFO\].*Quartz Solar API answers again for installation 1/);
});

test('a user action is one info line', async (t) => {
  const world = await createWorld();
  const lines = captureLogs(t);
  await world.gladys.fake.action('refresh');
  await world.gladys.fake.configUpdated({ capacity_1: '3', language: 'de' });
  await world.gladys.fake.sceneAction('find_sunniest_window', { hours: '2', within: '12' });
  assert.equal(lines.length, 3, lines.join('\n'));
});

test('nothing secret in the logs, even in debug: no token, no address, no location', async (t) => {
  const lines = captureLogs(t, 'debug');
  const world = await createWorld();
  world.api.down = true;
  world.clock.advance(61 * MINUTE);
  await world.app.cycle();
  await world.gladys.fake.action('refresh');
  world.api.down = false;
  world.api.status = 422;
  world.clock.advance(61 * MINUTE);
  await world.app.cycle();
  assert.ok(lines.length > 3);
  const all = lines.join('\n');
  // The integration token the supervisor gives the container.
  assert.doesNotMatch(all, /fake-integration-token/);
  // No request URL either (a public API, but the rule stays: no address).
  assert.doesNotMatch(all, /https?:\/\//);
  // The home location is personal data.
  assert.doesNotMatch(all, /43\.6|1\.44/);
});
