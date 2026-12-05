// -----------------------------------------------------------------------------
// The forecasts read, kept in /data (the one writable volume), so a restart
// at 15:00 still knows the morning of today. Losing the file is harmless (the
// next read starts at midnight again); failing to write it is logged in debug
// only, the forecasts in memory carry on.
// -----------------------------------------------------------------------------

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'quartz-solar:store' });
const FILE = 'forecasts.json';

/** @param {string} dataDir */
export function createForecastStore(dataDir) {
  const path = join(dataDir, FILE);
  return {
    /** @returns {Promise<Record<string, unknown>>} saved forecast by slot */
    async load() {
      try {
        const saved = JSON.parse(await readFile(path, 'utf8'));
        return saved && typeof saved === 'object' && saved.forecasts ? saved.forecasts : {};
      } catch (err) {
        if (err.code !== 'ENOENT') {
          logger.debug(`Saved forecasts unreadable, starting afresh (${err.message})`);
        }
        return {};
      }
    },

    /** @param {Array<{ slot: number, toJSON: () => object }>} forecasts */
    async save(forecasts) {
      try {
        await mkdir(dataDir, { recursive: true });
        const data = {
          forecasts: Object.fromEntries(forecasts.map((f) => [String(f.slot), f.toJSON()])),
        };
        await writeFile(`${path}.tmp`, JSON.stringify(data));
        await rename(`${path}.tmp`, path);
      } catch (err) {
        logger.debug(`Forecasts not saved (${err.message})`);
      }
    },
  };
}
