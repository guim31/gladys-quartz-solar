// -----------------------------------------------------------------------------
// The integration: registers every SDK handler on a GladysIntegration (or the
// SDK's fake Gladys in the tests) and runs the refresh cycle, so index.js stays
// a few lines and the tests drive the very same wiring.
//
// One cycle, every minute on the container's own timer (the core's onPoll is
// only a fallback, Gladys#3198):
//   1. read the forecast of each installation again when its refresh policy
//      says so (src/forecast.js: once an hour);
//   2. publish the states of the installations the user added — only the
//      values that changed, plus a heartbeat (the SDK deduplicates);
//   3. when a quarter hour begins, fire the scene trigger on the total of
//      the installations.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { buildDevice, buildStates, deviceIds } from './device.js';
import { createForecast } from './forecast.js';
import { ActionFailure, MESSAGES, TEXT } from './i18n.js';
import { createIssueLog } from './issues.js';
import { createSceneLedger } from './ledger.js';
import { findSunniestWindow, SCENE_ACTION } from './scenes.js';
import { summarize, sumSlots } from './solar.js';
import { createForecastStore } from './store.js';
import { systemTimeZone } from './time.js';
import { eventsForSlot } from './triggers.js';
import { buildForecastContent, WIDGET } from './widget.js';

const logger = createLogger({ name: 'quartz-solar' });

const MINUTE = 60 * 1000;
// A value that does not change (tomorrow's energy, at night) is sent again
// every 6 hours: without a recent value, Gladys shows "no recent value".
export const HEARTBEAT_MS = 6 * 60 * MINUTE;
// The core's onPoll runs a cycle only when the timer missed one.
const POLL_FALLBACK_MS = 90 * 1000;
// A quarter hour that began longer ago than this when the container saw it
// (started late) fires no trigger: the sun may be gone.
export const LATE_EVENT_MS = 10 * MINUTE;
// The houses have no change event: read again every 6 hours.
const HOUSES_REFRESH_MS = 6 * 60 * MINUTE;
// A user asking twice within this time gets the forecast just read.
const FORCED_READ_MIN_MS = 10 * MINUTE;
const SERIES = 'total';

/**
 * @param {object} gladys GladysIntegration instance
 * @param {object} [options] test seams
 * @param {typeof fetch} [options.fetch]
 * @param {() => number} [options.now]
 * @param {boolean} [options.timers] run the minute timer
 * @param {string} [options.dataDir] where the forecasts and the scene ledger are kept
 * @param {string} [options.timeZone] the clock of Gladys (TZ by default)
 */
export function createApp(gladys, options = {}) {
  const now = options.now ?? (() => Date.now());
  const timeZone = options.timeZone ?? systemTimeZone();
  const dataDir = options.dataDir ?? '/data';
  const ledger = createSceneLedger(dataDir);
  const store = createForecastStore(dataDir);
  const issues = createIssueLog(logger);
  const timers = options.timers ?? true;

  let config = normalizeConfig();
  /** @type {Map<number, ReturnType<typeof createForecast>>} by slot */
  let forecasts = new Map();
  let houses = [];
  let housesReadAt = null;
  let saved = {};
  let timer = null;
  let stopped = false;
  let running = null;
  let lastCycleAt = null;
  let lastStatus = null;
  const announced = new Set();
  // Set once the configuration, the saved forecasts and the ledger are loaded.
  let initialized = false;
  let initializing = Promise.resolve();

  const deviceCreated = (slot) =>
    (gladys.devices ?? []).some((device) => device.external_id === deviceIds(gladys, slot).device);

  async function setStatus(connected, message) {
    const key = JSON.stringify([connected, message ?? null]);
    if (key === lastStatus) {
      return;
    }
    try {
      await gladys.setConnectionStatus(connected, message);
      lastStatus = key;
    } catch (err) {
      // Sent again on the next cycle.
      logger.debug(`Connection status not sent (${err.message})`);
    }
  }

  /** Nudge the open dashboards; dropped silently while disconnected. */
  function refreshWidget() {
    try {
      gladys.requestWidgetRefresh(WIDGET.FORECAST);
    } catch (err) {
      logger.debug(`Widget refresh not sent (${err.message})`);
    }
  }

  async function readHouses() {
    try {
      houses = (await gladys.getHouses()) ?? [];
      housesReadAt = now();
      issues.ok('houses', 'Houses of Gladys read again');
    } catch (err) {
      issues.fail('houses', `Houses of Gladys not read (${err.message})`);
    }
  }

  /** The house of an installation: the chosen one, else the first located one. */
  function locate(installation) {
    const located = (house) =>
      house && Number.isFinite(house.latitude) && Number.isFinite(house.longitude);
    if (installation.house !== null) {
      const house = houses.find((candidate) => candidate.selector === installation.house);
      return located(house) ? house : null;
    }
    return houses.find(located) ?? null;
  }

  /** Forecasts for the installations of the config, their sites from the houses. */
  function applyConfig() {
    const next = new Map();
    for (const installation of config.installations) {
      const forecast =
        forecasts.get(installation.slot) ??
        createForecast({ slot: installation.slot, fetch: options.fetch, now, timeZone });
      const house = locate(installation);
      forecast.setSite(
        house === null
          ? null
          : {
              latitude: house.latitude,
              longitude: house.longitude,
              capacityKwp: installation.capacityKwp,
              tilt: installation.tilt,
              orientation: installation.orientation,
            },
      );
      // The forecast saved before a restart, once its site is known.
      if (forecast.restore(saved[String(installation.slot)])) {
        delete saved[String(installation.slot)];
      }
      next.set(installation.slot, forecast);
    }
    forecasts = next;
  }

  /** The total of the located installations, or null without any installation. */
  function total() {
    const located = [...forecasts.values()].filter((forecast) => forecast.site !== null);
    // An installation without any forecast yet would lower the total: wait
    // for it, unless the API refuses it or fails for hours (the status is red
    // then), so the others keep their scenes.
    const known = located.filter((forecast) => forecast.slots().length > 0);
    const waiting = located.some(
      (forecast) => forecast.slots().length === 0 && !forecast.givenUp(),
    );
    if (known.length === 0 || waiting) {
      return null;
    }
    return summarize(sumSlots(known.map((forecast) => forecast.slots())), now(), timeZone);
  }

  /** The oldest last read among the located installations. */
  function updatedAt() {
    const reads = [...forecasts.values()]
      .filter((forecast) => forecast.site !== null)
      .map((forecast) => forecast.updatedAt);
    return reads.length === 0 || reads.includes(null) ? null : Math.min(...reads);
  }

  /**
   * @param {ReturnType<typeof createForecast>} forecast
   * @param {string} reason
   * @param {{ rethrow?: boolean }} [options]
   */
  async function refresh(forecast, reason, { rethrow = false } = {}) {
    const { slot } = forecast;
    logger.debug(`Reading the forecast of installation ${slot} (${reason})`);
    try {
      const { count } = await forecast.refresh();
      if (!announced.has(slot)) {
        logger.info(`Quartz Solar API reachable: installation ${slot}, ${count} quarter hours`);
        announced.add(slot);
      } else {
        logger.debug(`Installation ${slot}: ${count} quarter hours read`);
      }
      issues.ok(`api:${slot}`, `Quartz Solar API answers again for installation ${slot}`);
      return true;
    } catch (err) {
      issues.fail(`api:${slot}`, `Forecast of installation ${slot} not read (${err.message})`);
      if (rethrow) {
        throw err;
      }
      return false;
    }
  }

  async function updateStatus() {
    if (config.invalid.length > 0) {
      await setStatus(false, TEXT.invalidCapacity);
      return;
    }
    if (forecasts.size === 0) {
      await setStatus(false, TEXT.noInstallation);
      return;
    }
    const all = [...forecasts.values()];
    if (all.some((forecast) => forecast.site === null)) {
      await setStatus(false, TEXT.noLocation);
      return;
    }
    if (all.some((forecast) => forecast.outage())) {
      await setStatus(false, TEXT.unreachable);
      return;
    }
    await setStatus(true);
  }

  async function publishStates() {
    const states = [];
    for (const forecast of forecasts.values()) {
      if (forecast.site !== null && deviceCreated(forecast.slot)) {
        states.push(
          ...buildStates(gladys, forecast.slot, summarize(forecast.slots(), now(), timeZone)),
        );
      }
    }
    if (states.length === 0) {
      return;
    }
    try {
      const { count } = await gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
      if (count > 0) {
        logger.debug(`${count} state(s) published`);
      }
      issues.ok('states', 'States accepted by Gladys again');
    } catch (err) {
      issues.fail('states', `Publishing the states failed (${err.message})`);
    }
  }

  async function fireSceneEvents() {
    const summary = total();
    const slot = summary?.current;
    if (!slot || ledger.done(SERIES, new Date(slot.start))) {
      return;
    }
    const start = new Date(slot.start);
    if (now() - slot.start > LATE_EVENT_MS) {
      logger.debug(`Quarter hour ${start.toISOString()} began too long ago: no scene event`);
      await ledger.markDone(SERIES, start);
      return;
    }
    const { events, runs } = eventsForSlot(summary.slots, slot, timeZone);
    for (const event of events) {
      const id = `${SERIES}:${event.id}`;
      if (ledger.sent(start, id) || ledger.silent(id, slot.start)) {
        continue;
      }
      try {
        await gladys.publishSceneEvent(event.key, event.data);
        ledger.markSent(start, id);
        // Once per sunny run, not once per quarter hour of it.
        await ledger.silence(id, event.until);
        logger.debug(`Scene event ${id} (until ${event.data.end_time})`);
        issues.ok('scene', 'Scene events accepted by Gladys again');
      } catch (err) {
        // Tried again on the next cycle, within LATE_EVENT_MS.
        issues.fail('scene', `Firing the scene event ${event.key} failed (${err.message})`);
        return;
      }
    }
    // The forecast now says a run goes on longer: still the same run.
    for (const run of runs) {
      const id = `${SERIES}:${run.id}`;
      if (ledger.silent(id, slot.start)) {
        await ledger.silence(id, run.until);
      }
    }
    await ledger.markDone(SERIES, start);
  }

  /**
   * @param {object} [cycleOptions]
   * @param {boolean} [cycleOptions.forceRefresh] read the API now
   * @param {boolean} [cycleOptions.events] fire the scene events; never from
   *   an action (a scene bound to the event would loop, SDK README)
   */
  async function runCycle({ forceRefresh = false, events = true } = {}) {
    lastCycleAt = now();
    if (housesReadAt === null || now() - housesReadAt >= HOUSES_REFRESH_MS) {
      await readHouses();
      applyConfig();
    }
    let read = false;
    // A forced read that fails is reported once the cycle is over: the other
    // installations are still read, saved and published.
    let failure = null;
    for (const forecast of forecasts.values()) {
      const forced =
        forceRefresh &&
        forecast.site !== null &&
        (forecast.lastSuccessAt === null || now() - forecast.lastSuccessAt >= FORCED_READ_MIN_MS);
      const reason = forced ? 'asked by the user' : forecast.dueReason();
      if (reason) {
        try {
          read = (await refresh(forecast, reason, { rethrow: forced })) || read;
        } catch (err) {
          failure ??= err;
        }
      }
    }
    if (read) {
      await store.save([...forecasts.values()]);
      refreshWidget();
    }
    if (gladys.connected !== false) {
      await updateStatus();
      await publishStates();
      if (events) {
        await fireSceneEvents();
      }
    } else {
      logger.debug('Gladys unreachable: nothing published');
    }
    if (failure) {
      throw failure;
    }
  }

  /**
   * One cycle; a second caller waits for the one in progress. A forced
   * refresh (the user's action) waits for it, then runs its own.
   */
  async function cycle(cycleOptions = {}) {
    while (running && cycleOptions.forceRefresh) {
      await running.catch(() => {});
    }
    if (running) {
      return running;
    }
    running = runCycle(cycleOptions);
    try {
      return await running;
    } finally {
      running = null;
    }
  }

  // The timer ticks 2 s after every minute, so a quarter hour that begins is
  // seen within seconds.
  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (!timers || stopped) {
      return;
    }
    const delay = MINUTE - (now() % MINUTE) + 2000;
    timer = setTimeout(async () => {
      timer = null;
      try {
        await cycle();
      } catch (err) {
        logger.error(`Refresh cycle failed (${err.message})`);
      } finally {
        schedule();
      }
    }, delay);
  }

  async function publishDevices() {
    await gladys.publishDiscoveredDevices(
      config.installations.map((installation) => buildDevice(gladys, installation, config)),
    );
  }

  // --- Handlers ---------------------------------------------------------------

  gladys.onScanRequest(async () => {
    logger.debug('onScanRequest -> publishing the devices');
    await publishDevices();
  });

  // The fallback: the core polls the device (when it does, Gladys#3198).
  gladys.onPoll(async () => {
    // Not before the configuration and the scene ledger are loaded: a cycle
    // with an empty ledger would fire events again.
    if (!initialized) {
      logger.debug('onPoll skipped: not initialized yet');
      return;
    }
    if (lastCycleAt !== null && now() - lastCycleAt < POLL_FALLBACK_MS) {
      logger.debug('onPoll skipped: the timer is running');
      return;
    }
    await cycle();
  });

  // The device was just added: the SDK forgot what it had published (Gladys
  // drops the states of a feature that did not exist yet), send it all now.
  const onDeviceChange = async () => {
    gladys.forgetPublishedStates();
    await publishStates();
    refreshWidget();
  };
  gladys.onDeviceCreated(onDeviceChange);
  gladys.onDeviceUpdated(onDeviceChange);

  gladys.onAction('refresh', async () => {
    await initializing;
    logger.info('Action refresh <- reading the forecast now');
    if (config.invalid.length > 0) {
      throw new ActionFailure(TEXT.invalidCapacity);
    }
    if (forecasts.size === 0) {
      throw new ActionFailure(TEXT.noInstallation);
    }
    // Houses may have moved since the last read.
    housesReadAt = null;
    try {
      await cycle({ forceRefresh: true, events: false });
    } catch (err) {
      throw new ActionFailure(MESSAGES.refreshFailed(err.message));
    }
    if ([...forecasts.values()].some((forecast) => forecast.site === null)) {
      throw new ActionFailure(TEXT.noLocation);
    }
    const summary = total();
    return MESSAGES.refreshed({
      count: forecasts.size,
      today: summary?.energyTodayKwh ?? null,
      tomorrow: summary?.energyTomorrowKwh ?? null,
    });
  });

  gladys.onSceneAction(SCENE_ACTION.SUNNIEST_WINDOW, async (fields) => {
    await initializing;
    // Nothing known yet (the container just started, the API was down): one try.
    if (![...forecasts.values()].some((forecast) => forecast.lastSuccessAt !== null)) {
      await cycle({ events: false });
    }
    const summary = total();
    if (summary === null || summary.current === null) {
      logger.info(`Scene action ${SCENE_ACTION.SUNNIEST_WINDOW} -> no forecast known`);
      throw new ActionFailure(MESSAGES.noForecastForScene);
    }
    const result = findSunniestWindow(summary, fields);
    if (result.invalid) {
      throw new ActionFailure(MESSAGES.invalidField(result.invalid));
    }
    if (result.stale) {
      logger.info(`Scene action ${SCENE_ACTION.SUNNIEST_WINDOW} -> forecast too short`);
      throw new ActionFailure(MESSAGES.noForecastForScene);
    }
    if (result.none) {
      logger.info(`Scene action ${SCENE_ACTION.SUNNIEST_WINDOW} -> no sun forecast`);
      throw new ActionFailure(MESSAGES.noSun(String(fields?.within)));
    }
    logger.info(
      `Scene action ${SCENE_ACTION.SUNNIEST_WINDOW} (${fields?.hours} h within ${fields?.within} h) -> ` +
        `${result.outputs.start_date} ${result.outputs.start_time}`,
    );
    return result.outputs;
  });

  gladys.onWidgetGet(WIDGET.FORECAST, async ({ language, settings }) =>
    buildForecastContent({
      total: config.installations.length === 0 ? null : (total() ?? emptyTotal()),
      located: [...forecasts.values()].some((forecast) => forecast.site !== null),
      updatedAt: updatedAt(),
      language,
      settings,
    }),
  );

  /** A total without any slot: installations configured, nothing located. */
  function emptyTotal() {
    return summarize([], now(), timeZone);
  }

  gladys.onConfigUpdated(async (newConfig) => {
    logger.info('Configuration updated');
    config = normalizeConfig(newConfig);
    // Another installation or language: every value may change, send them all.
    gladys.forgetPublishedStates();
    housesReadAt = null;
    await publishDevices();
    await cycle();
    refreshWidget();
  });

  gladys.on('connected', async () => {
    let done;
    if (!initialized) {
      initializing = new Promise((resolve) => {
        done = resolve;
      });
    }
    try {
      // Whatever was shown before the connection dropped, say it again.
      lastStatus = null;
      if (!initialized) {
        await ledger.load();
        saved = await store.load();
      }
      config = normalizeConfig(await gladys.getConfig());
      housesReadAt = null;
      initialized = true;
      done?.();
      await publishDevices();
      stopped = false;
      schedule();
      await cycle();
      // The nudges sent while the socket was down were dropped.
      refreshWidget();
    } catch (err) {
      logger.error(`Post-connection initialization failed (${err.message})`);
      await gladys.setConnectionStatus(false, TEXT.initFailed).catch(() => {});
    } finally {
      done?.();
    }
  });

  return {
    cycle,
    get forecasts() {
      return forecasts;
    },
    get config() {
      return config;
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      timer = null;
    },
  };
}
