import presets from '../presets-loader.js';
import logger from '../logger.js';
import type { SonosApiLike, SonosPlayer, SonosPreset } from '../../types/index.js';

function presetsAction(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  if (!values || values.length === 0 || !values[0]) {
    return Promise.resolve(Object.keys(presets));
  }

  const value = decodeURIComponent(String(values[0]));
  let preset: SonosPreset | undefined;
  if (value.startsWith('{')) {
    preset = JSON.parse(value) as SonosPreset;
  } else {
    preset = presets[value];
  }

  logger.info(`got preset ${preset}`);

  if (preset) {
    return player.system.applyPreset(preset);
  }

  const simplePresets = Object.keys(presets);
  return Promise.resolve(simplePresets);
}

/** Registers the `preset` Sonos action to apply a named preset from `presets-loader`. */
export default function register(api: SonosApiLike): void {
  api.registerAction('preset', presetsAction);
}
