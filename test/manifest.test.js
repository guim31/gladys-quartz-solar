// -----------------------------------------------------------------------------
// Consistency checks between `gladys-assistant-integration.json` and the code.
// The manifest is validated by the store indexer, but nothing there can know
// which handlers the code actually registers — these tests keep both in sync.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEFAULT_CONFIG, HOUSE_KEYS, LANGUAGES, ORIENTATION, SLOTS, TILT } from '../src/config.js';
import { ACTION_HOURS, ACTION_WITHIN, SCENE_ACTION } from '../src/scenes.js';
import { DURATIONS_MIN, THRESHOLDS_W, TRIGGER } from '../src/triggers.js';
import { WIDGET, WIDGET_DAYS, WIDGET_DEFAULTS } from '../src/widget.js';
import { createWorld, runMinutes } from './helpers/world.js';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const manifest = JSON.parse(await read('../gladys-assistant-integration.json'));
const pkg = JSON.parse(await read('../package.json'));

const keysOf = (list) => (list ?? []).map((entry) => entry.key);

// Minimum version of the manifest `gladys_version` range, e.g. [5, 1, 0].
function minGladysVersion() {
  const match = manifest.gladys_version.match(/>=\s*(\d+)\.(\d+)\.(\d+)/);
  assert.ok(match, 'gladys_version must declare a minimum version');
  return match.slice(1).map(Number);
}

function isAtLeast(version, required) {
  for (let i = 0; i < required.length; i += 1) {
    if (version[i] !== required[i]) {
      return version[i] > required[i];
    }
  }
  return true;
}

test('the identity of the integration', () => {
  assert.equal(manifest.type, 'device');
  assert.equal(manifest.name, 'Quartz Solar');
  assert.deepEqual(manifest.categories, ['energy']);
  // A public API on the Internet, nothing on the LAN.
  assert.deepEqual(manifest.transports, ['cloud']);
  // The coordinates of the houses (the install screen says so).
  assert.equal(manifest.location, true);
  // Worldwide: no country filter.
  assert.equal(manifest.countries, undefined);
  assert.equal(manifest.docker_image, `ghcr.io/guim31/gladys-quartz-solar:${manifest.version}`);
  assert.equal(
    manifest.cover_image,
    'https://raw.githubusercontent.com/guim31/gladys-quartz-solar/main/cover.png',
  );
});

test('capability fields and the houses source require the right Gladys', () => {
  // Widgets and scene triggers need 5.1, a `source: "houses"` select 5.2.
  assert.ok(isAtLeast(minGladysVersion(), [5, 2, 0]), manifest.gladys_version);
  assert.match(pkg.dependencies['@gladysassistant/integration-sdk'], /^\^0\.16\./);
});

test('the manifest version is the package version, and the image is tagged with it', () => {
  assert.equal(manifest.version, pkg.version, 'manifest version must match package.json');
  assert.ok(manifest.docker_image.endsWith(`:${manifest.version}`));
});

test('config_schema defaults are DEFAULT_CONFIG, and every config key is declared', () => {
  const fields = manifest.config_schema.filter((f) => f.type !== 'section');
  assert.deepEqual(keysOf(fields).sort(), [...Object.keys(DEFAULT_CONFIG), ...HOUSE_KEYS].sort());
  for (const field of fields) {
    if (HOUSE_KEYS.includes(field.key)) {
      // A dynamic select: no default, no options.
      assert.equal(field.source, 'houses');
      assert.equal(field.default, undefined);
      assert.equal(field.options, undefined);
      assert.notEqual(field.required, true);
      continue;
    }
    assert.equal(field.default, DEFAULT_CONFIG[field.key], `default of ${field.key}`);
    // A public API: nothing to keep secret.
    assert.notEqual(field.type, 'secret');
  }
  const field = (key) => fields.find((f) => f.key === key);
  assert.deepEqual(
    field('language').options.map((o) => o.value),
    LANGUAGES,
  );
  assert.equal(field('language').default, 'fr');
  for (const slot of SLOTS) {
    // A decimal peak power goes through a parsed string (no step on numbers).
    assert.equal(field(`capacity_${slot}`).type, 'string');
    assert.notEqual(field(`capacity_${slot}`).required, true);
    for (const [key, bounds] of [
      [`tilt_${slot}`, TILT],
      [`orientation_${slot}`, ORIENTATION],
    ]) {
      assert.equal(field(key).type, 'number');
      assert.equal(field(key).min, bounds.min);
      assert.equal(field(key).max, bounds.max);
      assert.ok(Number.isInteger(field(key).default), `${key}: integer default`);
    }
  }
});

test('section fields are purely presentational', () => {
  const sections = manifest.config_schema.filter((f) => f.type === 'section');
  assert.equal(sections.length, 1 + SLOTS.length);
  for (const section of sections) {
    assert.equal(section.required, undefined);
    assert.equal(section.default, undefined);
    assert.equal(section.placeholder, undefined);
    for (const link of section.links ?? []) {
      assert.match(link.url, /^https:\/\//);
    }
  }
  // The brand notice the store asks for, and what the service is.
  assert.match(sections[0].description.en, /Not affiliated with Open Climate Fix/);
  assert.match(sections[0].description.en, /non-profit/);
  assert.match(sections[0].description.en, /no guarantee/);
});

test('the catalog description holds 10 to 100 characters per language', () => {
  for (const [lang, text] of Object.entries(manifest.description)) {
    assert.ok(text.length >= 10 && text.length <= 100, `description.${lang}: ${text.length}`);
  }
});

test('every manifest action has a handler that answers', async () => {
  const { gladys } = await createWorld();
  assert.deepEqual(keysOf(manifest.actions), ['refresh']);
  for (const key of keysOf(manifest.actions)) {
    const ack = await gladys.fake.action(key);
    assert.equal(ack.success, true, `action ${key}: ${ack.error}`);
  }
});

test('the declared widget is the one the code serves', async () => {
  assert.deepEqual(keysOf(manifest.widgets), Object.values(WIDGET));
  const { gladys } = await createWorld();
  const ack = await gladys.fake.widgetGet(WIDGET.FORECAST);
  assert.equal(ack.success, true);
  const settings = manifest.widgets[0].settings;
  assert.deepEqual(
    settings.find((s) => s.key === 'days').options.map((o) => o.value),
    WIDGET_DAYS,
  );
  for (const setting of settings) {
    assert.equal(setting.default, WIDGET_DEFAULTS[setting.key], setting.key);
  }
});

test('the scene trigger is the one the code fires, with the same choices', () => {
  assert.deepEqual(keysOf(manifest.scene_triggers), Object.values(TRIGGER));
  const options = (field) =>
    manifest.scene_triggers[0].fields.find((f) => f.key === field).options.map((o) => o.value);
  assert.deepEqual(options('threshold'), THRESHOLDS_W);
  assert.deepEqual(options('duration'), DURATIONS_MIN);
  for (const field of manifest.scene_triggers[0].fields) {
    // One event goes out per matching value: a wildcard would run a scene
    // several times for the same run.
    assert.equal(field.required, true, field.key);
    assert.equal(field.type, 'select');
  }
});

test('the scene action is the one the code runs, its outputs the declared ones', async () => {
  assert.deepEqual(keysOf(manifest.scene_actions), Object.values(SCENE_ACTION));
  const [action] = manifest.scene_actions;
  const field = (key) => action.fields.find((f) => f.key === key);
  assert.deepEqual(
    field('hours').options.map((o) => o.value),
    ACTION_HOURS,
  );
  assert.deepEqual(
    field('within').options.map((o) => o.value),
    ACTION_WITHIN,
  );
  const { gladys } = await createWorld();
  const ack = await gladys.fake.sceneAction(SCENE_ACTION.SUNNIEST_WINDOW, {
    hours: field('hours').default,
    within: field('within').default,
  });
  assert.equal(ack.success, true, ack.error?.en);
  assert.deepEqual(Object.keys(ack.data.outputs).sort(), keysOf(action.outputs).sort());
  for (const output of action.outputs) {
    assert.equal(typeof ack.data.outputs[output.key], output.type, output.key);
  }
});

test('the event data carries exactly the declared variables and filters', async () => {
  // A day of the real forecast, from before sunrise.
  const world = await createWorld({ at: '2026-12-05T05:00:30Z' });
  await runMinutes(world, 14 * 60);
  const events = world.gladys.fake.sceneEvents;
  assert.ok(events.length > 0);
  const trigger = manifest.scene_triggers[0];
  for (const event of events) {
    assert.equal(event.key, trigger.key);
    const declared = [...keysOf(trigger.fields), ...keysOf(trigger.variables)];
    assert.deepEqual(Object.keys(event.data).sort(), declared.sort());
    for (const variable of trigger.variables) {
      assert.equal(typeof event.data[variable.key], variable.type, variable.key);
    }
    for (const field of trigger.fields) {
      assert.ok(
        field.options.some((o) => o.value === event.data[field.key]),
        `${field.key}: ${event.data[field.key]}`,
      );
    }
  }
});

test('the documentation exists in the four languages', async () => {
  for (const lang of ['en', 'fr', 'de', 'es']) {
    const doc = await read(`../docs/${lang}.md`);
    assert.ok(doc.length >= 300, `docs/${lang}.md`);
    assert.match(doc, /Open Climate Fix/);
  }
});
