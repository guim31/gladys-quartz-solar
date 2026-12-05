# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-05

### Added

- The solar production forecast of Quartz Solar (Open Climate Fix, open source,
  free, no key) for up to three installations: peak power, tilt, orientation and
  house of Gladys for each.
- One device per installation: forecast power now, energy of today, of the rest
  of today and of tomorrow, peak power of today and its time.
- A dashboard widget: the forecast curve of today or of today and tomorrow, all
  installations together, with the energies and the peak.
- A scene trigger: the forecast production goes above a threshold for at least
  a given time, once per sunny run.
- A scene action: find the sunniest forecast hours within the next 6 to 36
  hours.
- One request an hour per installation; the forecast of the day survives a
  restart.
- English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-quartz-solar/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-quartz-solar/releases/tag/v1.0.0
