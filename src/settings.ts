import { existsSync, mkdirSync, readFileSync } from 'fs';
import { resolve } from 'path';
import logger from './lib/logger.js';
import dirname from './lib/helpers/dirname.js';
import { validateSettings } from './lib/validate-settings.js';
import type { Settings } from './types/index.js';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function merge(target: Record<string, unknown>, source: Record<string, unknown>): void {
  Object.keys(source).forEach((key) => {
    const srcVal = source[key];
    const tgtVal = target[key];
    if (isPlainObject(srcVal) && isPlainObject(tgtVal)) {
      merge(tgtVal, srcVal);
    } else {
      target[key] = srcVal;
    }
  });
}

// Compiled to dist/settings.js -> project root is one directory up
const projectRoot = resolve(dirname(import.meta.url), '..');

const settings: Settings = {
  port: 5005,
  securePort: 5006,
  cacheDir: resolve(projectRoot, 'cache'),
  webroot: resolve(projectRoot, 'static'),
  presetDir: resolve(projectRoot, 'presets'),
  announceVolume: 40,
};

// Load user settings
const settingsJson = resolve(projectRoot, 'settings.json');
logger.info(`trying to load ${settingsJson}`);
try {
  const userSettings = JSON.parse(readFileSync(settingsJson, 'utf8')) as Record<string, unknown>;
  merge(settings as unknown as Record<string, unknown>, userSettings);
} catch (err) {
  logger.warn(`error loading ${settingsJson}, will use default settings`, err);
}

for (const warning of validateSettings(settings)) {
  logger.warn(`settings validation: ${warning}`);
}

if (!existsSync(settings.webroot + '/tts/')) {
  mkdirSync(settings.webroot + '/tts/', { recursive: true });
}

if (!existsSync(settings.cacheDir)) {
  try {
    mkdirSync(settings.cacheDir, { recursive: true });
  } catch (_err) {
    logger.warn(
      `Could not create cache directory ${settings.cacheDir}, please create it manually for all features to work.`
    );
  }
}

/**
 * Resolved runtime configuration merged from built-in defaults and `settings.json`.
 * Ensures required `tts/` and cache directories exist on startup.
 */
export default settings;
