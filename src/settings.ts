import { existsSync, mkdirSync, readFileSync } from 'fs';
import { resolve } from 'path';
import logger from './lib/logger.js';
import dirname from './lib/helpers/dirname.js';
import type { Settings } from './types/index.js';

function merge(target: Record<string, any>, source: Record<string, any>): void {
  Object.keys(source).forEach((key) => {
    if (
      source[key] !== null
      && typeof source[key] === 'object'
      && Object.getPrototypeOf(source[key]) === Object.prototype
      && target[key] !== undefined
    ) {
      merge(target[key], source[key]);
    } else {
      target[key] = source[key];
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
  const userSettings = JSON.parse(readFileSync(settingsJson, 'utf8')) as Record<string, any>;
  merge(settings, userSettings);
} catch (err) {
  logger.warn(`error loading ${settingsJson}, will use default settings`, err);
}

if (!existsSync(settings.webroot + '/tts/')) {
  mkdirSync(settings.webroot + '/tts/', { recursive: true });
}

if (!existsSync(settings.cacheDir)) {
  try {
    mkdirSync(settings.cacheDir, { recursive: true });
  } catch (err) {
    logger.warn(
      `Could not create cache directory ${settings.cacheDir}, please create it manually for all features to work.`
    );
  }
}

export default settings;
