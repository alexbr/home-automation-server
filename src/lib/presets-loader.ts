import { readdirSync, statSync, watch } from 'fs';
import { inspect } from 'util';
import { join, resolve } from 'path';
import { pathToFileURL } from 'url';
import { warn, debug, info } from './logger.js';
import tryLoadJson from './helpers/try-load-json.js';
import settings from '../settings.js';
import dirname from './helpers/dirname.js';
import type { SonosPreset } from '../types/index.js';

// Compiled to dist/lib/presets-loader.js -> project root is two directories up
const projectRoot = resolve(dirname(import.meta.url), '../..');

const PRESETS_PATH = settings.presetDir;
const PRESETS_FILENAME = join(projectRoot, 'presets.json');
const presets: Record<string, SonosPreset> = {};

function readPresetsFromDir(targetPresets: Record<string, SonosPreset>, presetPath: string): void {
  let files: string[];
  try {
    files = readdirSync(presetPath);
  } catch (_e) {
    warn(`Could not find dir ${presetPath}`);
    return;
  }

  files
    .map((name) => {
      const fullPath = join(presetPath, name);
      return {
        name,
        fullPath,
        stat: statSync(fullPath),
      };
    })
    .filter((file) => {
      return !file.stat.isDirectory()
        && !file.name.startsWith('.')
        && file.name.endsWith('.json');
    })
    .forEach((file) => {
      const presetName = file.name.replace(/\.json/i, '');
      const preset = tryLoadJson(file.fullPath);
      if (Object.keys(preset).length === 0) {
        warn(`could not parse preset file ${file.name}, please make sure syntax conforms with JSON5.`);
        return;
      }

      targetPresets[presetName] = preset as SonosPreset;
    });
}

async function readPresetsFromFile(targetPresets: Record<string, SonosPreset>, filename: string): Promise<void> {
  try {
    const presetStat = statSync(filename);
    if (!presetStat.isFile()) {
      return;
    }

    const filePresets = (await import(pathToFileURL(filename).href)) as Record<string, SonosPreset>;
    Object.keys(filePresets).forEach((presetName) => {
      targetPresets[presetName] = filePresets[presetName];
    });

    warn(
      'You are using a presets.json file! '
      + 'Consider migrating your presets into the presets/ '
      + 'folder instead, and enjoy auto-reloading of presets when you change them'
    );
  } catch (_err) {
    debug('no presets.json file exists, skipping');
  }
}

async function initPresets(): Promise<void> {
  Object.keys(presets).forEach((presetName) => {
    delete presets[presetName];
  });
  await readPresetsFromFile(presets, PRESETS_FILENAME);
  readPresetsFromDir(presets, PRESETS_PATH);
  info('Presets loaded:', inspect(presets, { depth: null }));
}

await initPresets();
let watchTimeout: ReturnType<typeof setTimeout> | undefined;
try {
  watch(PRESETS_PATH, { persistent: false }, () => {
    if (watchTimeout) {
      clearTimeout(watchTimeout);
    }
    watchTimeout = setTimeout(initPresets, 200);
  });
} catch (e: unknown) {
  warn(`Could not start watching dir ${PRESETS_PATH}, will not auto reload any presets. Make sure the dir exists`);
  warn(e instanceof Error ? e.message : String(e));
}

/**
 * Live map of named Sonos presets loaded from `presets.json` and JSON files in `settings.presetDir`.
 * Automatically reloads when files inside `settings.presetDir` change.
 */
export default presets;
