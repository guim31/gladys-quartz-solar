// -----------------------------------------------------------------------------
// The clock of the times shown to the user, and of "today".
//
// The forecast is a series of UTC quarter hours. The days (today, tomorrow)
// and the times the user reads (the peak, the scene variables, the widget)
// are on the clock of Gladys: the supervisor gives the container its time
// zone (TZ).
// -----------------------------------------------------------------------------

const formatters = new Map();

/**
 * @param {string} locale
 * @param {string} timeZone
 * @param {Intl.DateTimeFormatOptions} options
 */
function formatter(locale, timeZone, options) {
  const key = JSON.stringify([locale, timeZone, options]);
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat(locale, { timeZone, ...options });
    formatters.set(key, found);
  }
  return found;
}

/**
 * @param {Date} date
 * @param {string} timeZone
 */
function parts(date, timeZone) {
  const found = {};
  const format = formatter('en-GB', timeZone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  for (const { type, value } of format.formatToParts(date)) {
    found[type] = value;
  }
  return found;
}

/**
 * `HH:MM` on the clock of `timeZone`.
 * @param {Date} date
 * @param {string} timeZone
 */
export function clockTime(date, timeZone) {
  const { hour, minute } = parts(date, timeZone);
  return `${hour}:${minute}`;
}

/**
 * `YYYY-MM-DD` on the clock of `timeZone`.
 * @param {Date} date
 * @param {string} timeZone
 */
export function localDay(date, timeZone) {
  const { year, month, day } = parts(date, timeZone);
  return `${year}-${month}-${day}`;
}

/**
 * The time zone of the container (the TZ the supervisor sets), UTC without it.
 */
export function systemTimeZone() {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/**
 * How far the clock of `timeZone` is ahead of UTC at `ms`, in ms.
 * @param {number} ms
 * @param {string} timeZone
 */
function offset(ms, timeZone) {
  const { year, month, day, hour, minute } = parts(new Date(ms), timeZone);
  const local = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
  );
  return local - Math.floor(ms / 60000) * 60000;
}

/**
 * The instant (ms) the local day of `ms` begins, on the clock of `timeZone`.
 * @param {number} ms
 * @param {string} timeZone
 */
export function startOfDay(ms, timeZone) {
  const { year, month, day } = parts(new Date(ms), timeZone);
  const midnight = Date.UTC(Number(year), Number(month) - 1, Number(day));
  let start = midnight - offset(midnight, timeZone);
  // Across a daylight saving change, the offset of midnight differs.
  start = midnight - offset(start, timeZone);
  return start;
}

/**
 * The instant (ms) the local day after the one of `ms` begins.
 * @param {number} ms
 * @param {string} timeZone
 */
export function startOfNextDay(ms, timeZone) {
  // 26 hours later is always the next day, even on a 25-hour day.
  return startOfDay(startOfDay(ms, timeZone) + 26 * 60 * 60 * 1000, timeZone);
}

/**
 * The short weekday then the time: "Tue 03:00", "mar. 03:00", "Di. 03:00".
 * A forecast reaches a week ahead: the weekday tells which day.
 * @param {Date} date
 * @param {string} timeZone
 * @param {string} language
 */
export function weekdayTime(date, timeZone, language) {
  const weekday = formatter(language, timeZone, { weekday: 'short' }).format(date);
  return `${weekday} ${clockTime(date, timeZone)}`;
}

/**
 * Day, month and time: "16/11 15:05" (the order and separator of the
 * language).
 * @param {Date} date
 * @param {string} timeZone
 * @param {string} language
 */
export function dayMonthTime(date, timeZone, language) {
  // en-GB: the day first, like the other languages ("16/11", not "11/16").
  const locale = language === 'en' ? 'en-GB' : language;
  const day = formatter(locale, timeZone, { day: '2-digit', month: '2-digit' }).format(date);
  return `${day} ${clockTime(date, timeZone)}`;
}
