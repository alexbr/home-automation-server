import presets from '../presets-loader.js';
import logger from '../logger.js';
import type { SonosApiLike } from '../../types/index.js';

function presetsAction(player: any, values: any[]): Promise<any> {
  const value = decodeURIComponent(values[0]);
  let preset: any;
  if (value.startsWith('{')) {
    preset = JSON.parse(value);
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

export default function register(api: SonosApiLike): void {
  api.registerAction('preset', presetsAction);
}
