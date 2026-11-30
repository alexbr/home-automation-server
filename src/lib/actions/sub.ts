import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function sub(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  if (!player.hasSub) {
    return Promise.reject(new Error('This zone doesn\'t have a SUB connected'));
  }

  const action = String(values[0]);
  const value = String(values[1] ?? '');

  switch (action) {
    case 'on':
      return player.subEnable();
    case 'off':
      return player.subDisable();
    case 'gain':
      return player.subGain(value);
    case 'crossover':
      return player.subCrossover(value);
    case 'polarity':
      return player.subPolarity(value);
  }

  return Promise.resolve({
    message: 'Valid options are on, off, gain, crossover, polarity',
  });
}

/** Registers the `sub` Sonos action to control subwoofer state and gain settings. */
export default function register(api: SonosApiLike): void {
  api.registerAction('sub', sub);
}
