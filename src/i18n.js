// -----------------------------------------------------------------------------
// Every text the integration shows to the user, in the four languages of the
// Gladys interface (en, fr, de, es). German says "du", Spanish says "usted",
// like the rest of guim31's integrations.
//
//   - DEVICE_NAMES : the device of each installation slot;
//   - NAMES        : the feature names, frozen when the user adds the device,
//                    in the language of the configuration;
//   - TEXT         : the fixed texts (widget, connection status, errors);
//   - MESSAGES     : the texts built from a value.
//
// test/i18n.test.js checks that every entry carries exactly the four
// languages.
// -----------------------------------------------------------------------------

const BASE_NAMES = {
  en: 'Quartz solar forecast',
  fr: 'Prévision solaire Quartz',
  de: 'Quartz-Solarprognose',
  es: 'Previsión solar Quartz',
};

/** Device names, by language then slot: the first one without a number. */
export const DEVICE_NAMES = Object.fromEntries(
  Object.entries(BASE_NAMES).map(([lang, name]) => [
    lang,
    { 1: name, 2: `${name} 2`, 3: `${name} 3` },
  ]),
);

/** Feature names, by language then feature key (≤ 40 characters). */
export const NAMES = {
  en: {
    power_now: 'Forecast power now',
    energy_today: 'Forecast energy today',
    energy_remaining_today: 'Forecast energy rest of today',
    energy_tomorrow: 'Forecast energy tomorrow',
    peak_power_today: 'Forecast peak power today',
    peak_time_today: 'Time of the forecast peak today',
  },
  fr: {
    power_now: 'Puissance prévue maintenant',
    energy_today: "Énergie prévue aujourd'hui",
    energy_remaining_today: 'Énergie prévue reste du jour',
    energy_tomorrow: 'Énergie prévue demain',
    peak_power_today: "Pic de puissance prévu aujourd'hui",
    peak_time_today: "Heure du pic prévu aujourd'hui",
  },
  de: {
    power_now: 'Prognoseleistung jetzt',
    energy_today: 'Prognose Energie heute',
    energy_remaining_today: 'Prognose Energie restlicher Tag',
    energy_tomorrow: 'Prognose Energie morgen',
    peak_power_today: 'Prognose Spitzenleistung heute',
    peak_time_today: 'Uhrzeit der Prognosespitze heute',
  },
  es: {
    power_now: 'Potencia prevista ahora',
    energy_today: 'Energía prevista hoy',
    energy_remaining_today: 'Energía prevista resto del día',
    energy_tomorrow: 'Energía prevista mañana',
    peak_power_today: 'Potencia pico prevista hoy',
    peak_time_today: 'Hora del pico previsto hoy',
  },
};

/** Fixed texts. */
export const TEXT = {
  caption: {
    en: 'Quartz Solar forecast (Open Climate Fix)',
    fr: 'Prévision Quartz Solar (Open Climate Fix)',
    de: 'Prognose Quartz Solar (Open Climate Fix)',
    es: 'Previsión Quartz Solar (Open Climate Fix)',
  },
  noInstallation: {
    en: 'No installation yet: enter the peak power of your panels in the configuration.',
    fr: 'Aucune installation : saisissez la puissance crête de vos panneaux dans la configuration.',
    de: 'Noch keine Anlage: Gib die Spitzenleistung deiner Module in der Konfiguration ein.',
    es: 'Ninguna instalación: introduzca la potencia pico de sus paneles en la configuración.',
  },
  invalidCapacity: {
    en: 'A peak power cannot be read: write it in kWp, for example 3.5.',
    fr: 'Une puissance crête est illisible : écrivez-la en kWc, par exemple 3,5.',
    de: 'Eine Spitzenleistung ist nicht lesbar: Schreib sie in kWp, zum Beispiel 3,5.',
    es: 'No se puede leer una potencia pico: escríbala en kWp, por ejemplo 3,5.',
  },
  noLocation: {
    en: 'No location: set the position of the house in Settings > Houses.',
    fr: 'Aucune position : renseignez celle de la maison dans Paramètres > Maisons.',
    de: 'Kein Standort: Lege die Position des Hauses unter Einstellungen > Zuhause fest.',
    es: 'Sin ubicación: defina la posición de la casa en Configuración > Viviendas.',
  },
  unreachable: {
    en: 'The Quartz Solar API does not answer: the last forecast read stays in use.',
    fr: "L'API Quartz Solar ne répond pas : la dernière prévision lue reste utilisée.",
    de: 'Die Quartz-Solar-API antwortet nicht: Die zuletzt gelesene Prognose bleibt in Gebrauch.',
    es: 'La API de Quartz Solar no responde: se sigue usando la última previsión leída.',
  },
  initFailed: {
    en: 'The integration could not start: see its logs.',
    fr: "L'intégration n'a pas pu démarrer : voir ses journaux.",
    de: 'Die Integration konnte nicht starten: siehe ihre Protokolle.',
    es: 'La integración no pudo iniciarse: consulte sus registros.',
  },
  noForecast: {
    en: 'No forecast yet: the API has not answered. It is asked again within minutes.',
    fr: "Pas encore de prévision : l'API n'a pas répondu. Elle est réinterrogée dans quelques minutes.",
    de: 'Noch keine Prognose: Die API hat nicht geantwortet. Neue Abfrage in wenigen Minuten.',
    es: 'Aún no hay previsión: la API no ha respondido. Se volverá a consultar en unos minutos.',
  },
  now: { en: 'Now', fr: 'Maintenant', de: 'Jetzt', es: 'Ahora' },
  today: { en: 'Today', fr: "Aujourd'hui", de: 'Heute', es: 'Hoy' },
  remaining: {
    en: 'Rest of today',
    fr: 'Reste du jour',
    de: 'Rest des Tages',
    es: 'Resto del día',
  },
  tomorrow: { en: 'Tomorrow', fr: 'Demain', de: 'Morgen', es: 'Mañana' },
  forecast: { en: 'Forecast', fr: 'Prévision', de: 'Prognose', es: 'Previsión' },
  peak: { en: 'Peak today', fr: "Pic aujourd'hui", de: 'Spitze heute', es: 'Pico hoy' },
  peakTomorrow: { en: 'Peak tomorrow', fr: 'Pic demain', de: 'Spitze morgen', es: 'Pico mañana' },
  updated: { en: 'Updated', fr: 'Mise à jour', de: 'Aktualisiert', es: 'Actualizada' },
};

/**
 * The text of a language, English when the language is unknown.
 * @param {Record<string, string>} text
 * @param {string} [language]
 */
export function pick(text, language) {
  return text[language] ?? text.en;
}

/**
 * @param {number | null} value
 * @param {string} language
 * @param {number} [digits]
 */
export function formatNumber(value, language, digits = 1) {
  if (value === null || value === undefined) {
    return '-';
  }
  return new Intl.NumberFormat(language, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** Texts built from values. */
export const MESSAGES = {
  /**
   * @param {{ count: number, today: number | null, tomorrow: number | null }} values
   *   kWh of all the installations
   */
  refreshed({ count, today, tomorrow }) {
    const t = (lang) => formatNumber(today, lang);
    const m = (lang) => formatNumber(tomorrow, lang);
    return {
      en: `Forecast read (${count} installation(s)): ${t('en')} kWh today, ${m('en')} kWh tomorrow.`,
      fr: `Prévision lue (${count} installation(s)) : ${t('fr')} kWh aujourd'hui, ${m('fr')} kWh demain.`,
      de: `Prognose gelesen (${count} Anlage(n)): ${t('de')} kWh heute, ${m('de')} kWh morgen.`,
      es: `Previsión leída (${count} instalación(es)): ${t('es')} kWh hoy, ${m('es')} kWh mañana.`,
    };
  },

  /** @param {string} reason */
  refreshFailed(reason) {
    return {
      en: `The forecast could not be read (${reason}). The last forecast read stays in use.`,
      fr: `La prévision n'a pas pu être lue (${reason}). La dernière prévision lue reste utilisée.`,
      de: `Die Prognose konnte nicht gelesen werden (${reason}). Die zuletzt gelesene Prognose bleibt in Gebrauch.`,
      es: `No se pudo leer la previsión (${reason}). Se sigue usando la última previsión leída.`,
    };
  },

  noForecastForScene: {
    en: 'No solar forecast known yet: check the configuration and the status of the integration.',
    fr: "Aucune prévision solaire connue pour l'instant : vérifiez la configuration et l'état de l'intégration.",
    de: 'Noch keine Solarprognose bekannt: Prüfe die Konfiguration und den Status der Integration.',
    es: 'Todavía no se conoce ninguna previsión solar: revise la configuración y el estado de la integración.',
  },

  /** @param {string} within hours */
  noSun(within) {
    return {
      en: `No solar production forecast in the next ${within} hours.`,
      fr: `Aucune production solaire prévue dans les ${within} prochaines heures.`,
      de: `Keine Solarproduktion in den nächsten ${within} Stunden vorhergesagt.`,
      es: `No se prevé producción solar en las próximas ${within} horas.`,
    };
  },

  /** @param {string} field */
  invalidField(field) {
    return {
      en: `Unknown value for the field "${field}".`,
      fr: `Valeur inconnue pour le champ « ${field} ».`,
      de: `Unbekannter Wert für das Feld „${field}“.`,
      es: `Valor desconocido para el campo «${field}».`,
    };
  },
};

/**
 * An action failure: Gladys shows in red what a handler throws, and the
 * message is the multi-language object.
 */
export class ActionFailure extends Error {
  /** @param {Record<string, string>} text */
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}
