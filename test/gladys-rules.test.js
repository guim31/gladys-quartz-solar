// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on the devices built from real forecasts
// of 5 December 2026, in every configuration and every feature-name
// language, and on the states they publish.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createWorld } from './helpers/world.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

const THREE = {
  capacity_1: '3',
  tilt_1: 30,
  orientation_1: 180,
  capacity_2: '2,4',
  tilt_2: 20,
  orientation_2: 90,
  capacity_3: '0.8',
  tilt_3: 90,
  orientation_3: 270,
};

const scenarios = [
  { label: 'one installation, French names', config: { capacity_1: '3' }, count: 1 },
  { label: 'three installations', config: THREE, count: 3 },
  { label: 'English names', config: { ...THREE, language: 'en' }, count: 3 },
  { label: 'German names', config: { ...THREE, language: 'de' }, count: 3 },
  { label: 'Spanish names', config: { ...THREE, language: 'es' }, count: 3 },
  { label: 'a large farm roof', config: { capacity_1: '9999' }, count: 1 },
];

for (const scenario of scenarios) {
  test(`the discovered device follows the Gladys rules (${scenario.label})`, async () => {
    const { gladys } = await createWorld({ config: scenario.config });
    const devices = gladys.fake.discoveredDevices;
    assert.equal(devices.length, scenario.count);
    assert.equal(new Set(devices.map((d) => d.external_id)).size, devices.length);
    assert.equal(new Set(devices.map((d) => d.name)).size, devices.length);

    for (const device of devices) {
      const where = device.name;

      // should_poll: true if and only if poll_frequency is provided, in ms.
      if (device.poll_frequency === undefined) {
        assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
      } else {
        assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
        assert.ok(
          table.poll_frequencies_ms.includes(device.poll_frequency),
          `${where}: poll_frequency ${device.poll_frequency} is not one of ${table.poll_frequencies_ms}`,
        );
      }

      assert.ok(device.features.length > 0, `${where}: no feature`);
      const externalIds = new Set();
      const names = new Set();
      for (const feature of device.features) {
        const at = `${where} / ${feature.name}`;
        const pair = table.pairs[`${feature.category}/${feature.type}`];
        assert.ok(pair, `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`);
        assert.ok(
          pair.label_en && pair.label_fr && pair.icon,
          `${at}: couple without label or icon`,
        );

        assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
        assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
        assert.ok(
          Number.isFinite(feature.min) && Number.isFinite(feature.max),
          `${at}: finite min/max`,
        );
        assert.ok(feature.min <= feature.max, `${at}: min > max`);
        assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only must be a boolean`);
        assert.equal(
          typeof feature.has_feedback,
          'boolean',
          `${at}: has_feedback must be a boolean`,
        );
        if (feature.unit !== undefined) {
          assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
          const allowed = table.units_by_category[feature.category];
          if (allowed) {
            assert.ok(
              allowed.includes(feature.unit),
              `${at}: ${feature.unit} not a ${feature.category} unit`,
            );
          }
        }

        assert.ok(!externalIds.has(feature.external_id), `${at}: duplicate external_id`);
        externalIds.add(feature.external_id);
        assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
        names.add(feature.name);
      }
    }
  });
}

for (const scenario of scenarios) {
  test(`every published state fits its feature (${scenario.label})`, async () => {
    const world = await createWorld({ config: scenario.config });
    // A whole day, quarter hour by quarter hour: night, sunrise, peak, sunset.
    for (let i = 0; i < 96; i += 1) {
      world.clock.advance(15 * 60 * 1000);
      await world.app.cycle();
    }
    const { gladys } = world;
    const features = new Map(
      gladys.fake.discoveredDevices.flatMap((d) => d.features).map((f) => [f.external_id, f]),
    );
    assert.ok(gladys.fake.states.length >= features.size);
    assert.equal(
      new Set(gladys.fake.states.map((s) => s.device_feature_external_id)).size,
      features.size,
      'every feature received a state',
    );
    for (const state of gladys.fake.states) {
      const feature = features.get(state.device_feature_external_id);
      assert.ok(feature, `state for an unknown feature ${state.device_feature_external_id}`);
      if (feature.category === 'text') {
        // A text feature receives { text }, never empty.
        assert.equal(typeof state.text, 'string');
        assert.ok(state.text.length > 0);
      } else {
        assert.equal(typeof state.state, 'number');
        assert.ok(
          state.state >= feature.min && state.state <= feature.max,
          `${feature.name}: ${state.state}`,
        );
      }
    }
  });
}
