import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function nightMode(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const enable = values[0] === 'on';
  return player.nightMode(enable);
}

function speechEnhancement(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const enable = values[0] === 'on';
  return player.speechEnhancement(enable);
}

function bass(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const level = parseInt(String(values[0]), 10);
  return player.setBass(level);
}

function treble(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const level = parseInt(String(values[0]), 10);
  return player.setTreble(level);
}

/** Registers the `nightmode`, `speechenhancement`, `bass`, and `treble` Sonos EQ actions. */
export default function register(api: SonosApiLike): void {
  api.registerAction('nightmode', nightMode);
  api.registerAction('speechenhancement', speechEnhancement);
  api.registerAction('bass', bass);
  api.registerAction('treble', treble);
}
