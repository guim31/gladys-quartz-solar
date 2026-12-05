# Quartz Solar for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration that
forecasts the production of your solar panels every 15 minutes for the next 48
hours, to run the washing machine, the water heater or the pool pump on the sun.

The forecast is
[Quartz Solar](https://github.com/openclimatefix/open-source-quartz-solar-forecast),
the open source solar forecast of [Open Climate Fix](https://openclimatefix.org),
a non-profit: a model trained on about 25,000 solar sites, fed with the
Open-Meteo weather forecast, behind a free public API without account or key,
provided with no guarantee.

> Developed without the hardware: feedback welcome.

## Features

- Up to three installations (peak power, tilt, orientation, house), one device
  each: forecast power now; energy of today, of the rest of today and of
  tomorrow; peak power of today and its time. The same features as the
  Forecast.Solar integration, to compare both forecasts.
- A dashboard widget: the forecast curve of today (or today and tomorrow) of all
  installations together, with tiles and status lines that can be hidden.
- Scene trigger: _the forecast production goes above a threshold_ for at least
  a given time (once per sunny run).
- Scene action: _find the sunniest forecast hours_ within the next 6 to 36
  hours.
- Texts in English, French, German and Spanish.

## Requirements

- Gladys Assistant 5.2.0 or later.
- A house with its location in Gladys: the integration asks for the location
  of the houses (`location: true`).
- Internet access from Gladys.

## Installation

In Gladys: **Integrations → Install from GitHub**, then enter
`https://github.com/guim31/gladys-quartz-solar`. Enter the peak power of your
panels, add the devices from the **Discovery** tab and the widget from a
dashboard.

User documentation: [English](docs/en.md), [Français](docs/fr.md),
[Deutsch](docs/de.md), [Español](docs/es.md).

## How it works

`POST https://open.quartz.solar/forecast/` with the site (coordinates of the
house rounded to 0.01°, kWp, tilt, orientation) and a UTC timestamp answers the
power in kW every 15 minutes for 48 hours. The first request of a day starts at
local midnight, so today is whole; the next ones, once an hour per
installation, start at the current quarter hour, and the past quarter hours
keep the forecast made for them. The forecasts are kept in
`/data/forecasts.json`, the quarter hours whose scene events are out in
`/data/scene-events.json`: a restart neither loses today nor fires a trigger
twice. The container's own minute timer publishes the states that changed (the
core's poll is only a fallback).

## Limitations

- A forecast with no guarantee, from a model trained mostly on British sites:
  shade, snow, inverter clipping and batteries are not modelled.
- Depends on a free service run by a non-profit.
- The scene filters only compare equalities: thresholds and durations are fixed
  lists.

## Development

Node.js 22+, ESM, no build step. The only runtime dependency is
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js).

```bash
npm install
npm test              # node --test, against the SDK's fake Gladys and a fake API
QUARTZ_LIVE=1 node --test test/live.test.js   # against the real API
npm run lint
npm run format:check
npx github:GladysAssistant/integration-store .   # store validator
```

See [`CLAUDE.md`](CLAUDE.md) for the architecture and the project rules.

## Credits

- Forecast: [Open Quartz Solar Forecast](https://github.com/openclimatefix/open-source-quartz-solar-forecast)
  by Open Climate Fix (MIT license), and its public API. The fixtures of
  `test/fixtures/api/` are real answers of 5 December 2026, for a public place
  of Toulouse.
- The structure, trigger and widget come from
  [gladys-spot-forecast](https://github.com/guim31/gladys-spot-forecast); the
  features mirror [gladys-forecastsolar](https://github.com/prohand/gladys-forecastsolar)
  by prohand.
- Cover: the logo of Open Climate Fix, from its GitHub organisation.

## License

[Apache-2.0](LICENSE). Quartz and Open Climate Fix are names of their owner;
this project is not affiliated with Open Climate Fix.
