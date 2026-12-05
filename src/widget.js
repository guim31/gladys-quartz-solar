// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): the forecast curve of
// the day, for all the installations together.
//
// Inline values, not device-bound tiles: the widget works before a device is
// added, and adds up the installations. Layout, within the core budget
// (8 components, 2 texts):
//   caption   the source (Quartz Solar, Open Climate Fix)
//   tiles     now, today, rest of today, tomorrow           (show_tiles)
//   chart     today, or today and tomorrow (area, kW), the peak marked,
//             "now" drawn by the core
//   status    the peak and when the forecast was read       (show_status)
// -----------------------------------------------------------------------------

import { WIDGET_CHART_TYPES, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { LANGUAGES } from './config.js';
import { formatNumber, pick, TEXT } from './i18n.js';
import { SLOT_MS } from './quartz.js';
import { clockTime, dayMonthTime } from './time.js';

export const WIDGET = { FORECAST: 'forecast' };
export const WIDGET_DAYS = ['1', '2'];
export const WIDGET_DEFAULTS = { days: '1', show_tiles: true, show_status: true };

const round3 = (value) => Math.round(value * 1000) / 1000 + 0;

/** Seconds until the next quarter hour (the power now changes), within the core bounds. */
function ttlSeconds(at) {
  const toNext = Math.ceil((SLOT_MS - (at % SLOT_MS)) / 1000);
  return Math.min(900, Math.max(10, toNext + 5));
}

/**
 * @param {object} options
 * @param {ReturnType<typeof import('./solar.js').summarize> | null} options.total
 *   all the installations; null when none is configured
 * @param {number | null} options.updatedAt the oldest last read of the installations
 * @param {boolean} [options.located] an installation has a location
 * @param {string} options.language the user's language, sent by the core
 * @param {Record<string, unknown>} [options.settings] the widget's settings
 */
export function buildForecastContent({
  total,
  updatedAt,
  located = true,
  language: raw,
  settings = {},
}) {
  const language = LANGUAGES.includes(raw) ? raw : 'en';
  const t = (text) => pick(text, language);
  const days = WIDGET_DAYS.includes(String(settings.days))
    ? Number(settings.days)
    : Number(WIDGET_DEFAULTS.days);
  const showTiles = settings.show_tiles ?? WIDGET_DEFAULTS.show_tiles;
  const showStatus = settings.show_status ?? WIDGET_DEFAULTS.show_status;

  if (total === null) {
    return {
      ttl_seconds: 300,
      components: [{ type: 'text', variant: 'body', text: t(TEXT.noInstallation) }],
    };
  }
  const shown = days === 2 ? [...total.today, ...total.tomorrow] : total.today;
  if (shown.length === 0) {
    return {
      ttl_seconds: 120,
      components: [
        { type: 'text', variant: 'body', text: t(located ? TEXT.noForecast : TEXT.noLocation) },
      ],
    };
  }
  const { timeZone } = total;
  const components = [{ type: 'text', variant: 'caption', text: t(TEXT.caption) }];

  if (showTiles !== false) {
    const tile = (label, value, unit, icon) => {
      if (value !== null) {
        components.push({ type: 'value', label: t(label), value, unit, icon });
      }
    };
    tile(TEXT.now, total.powerNowW === null ? null : round3(total.powerNowW / 1000), 'kW', 'sun');
    tile(TEXT.today, total.energyTodayKwh, 'kWh', 'calendar');
    tile(TEXT.remaining, total.remainingTodayKwh, 'kWh', 'clock');
    tile(TEXT.tomorrow, total.energyTomorrowKwh, 'kWh', 'sunrise');
  }

  const peakOf = (slots) =>
    slots.reduce((best, slot) => (best === null || slot.kw > best.kw ? slot : best), null);
  const peaks = [
    [TEXT.peak, total.peakToday],
    ...(days === 2 ? [[TEXT.peakTomorrow, peakOf(total.tomorrow)]] : []),
  ].filter(([, slot]) => slot && slot.kw > 0);

  components.push({
    type: 'chart',
    chart_type: WIDGET_CHART_TYPES.AREA,
    unit: 'kW',
    series: [
      {
        name: t(TEXT.forecast),
        points: shown.map((slot) => ({
          t: new Date(slot.start).toISOString(),
          v: round3(slot.kw),
        })),
      },
    ],
    annotations: peaks.map(([label, slot]) => ({
      t: new Date(slot.start).toISOString(),
      value: round3(slot.kw),
      label: `${t(label)} ${clockTime(new Date(slot.start), timeZone)}`,
      color: WIDGET_COLORS.WARNING,
    })),
    now_marker: true,
  });

  if (showStatus !== false) {
    const items = [];
    if (total.peakToday) {
      items.push({
        label: t(TEXT.peak),
        value: `${clockTime(new Date(total.peakToday.start), timeZone)} · ${formatNumber(total.peakToday.kw, language, 2)} kW`,
        icon: 'sun',
        color: WIDGET_COLORS.WARNING,
      });
    }
    if (updatedAt !== null) {
      items.push({
        label: t(TEXT.updated),
        value: dayMonthTime(new Date(updatedAt), timeZone, language),
        icon: 'refresh-cw',
        color: WIDGET_COLORS.NEUTRAL,
      });
    }
    if (items.length > 0) {
      components.push({ type: 'status', items });
    }
  }

  return { ttl_seconds: ttlSeconds(total.at), components };
}
