import type { SonosApiLike } from '../../types/index.js';

function nightMode(player: any, values: any[]): any {
  const enable = values[0] === 'on';
  return player.nightMode(enable);
}

function speechEnhancement(player: any, values: any[]): any {
  const enable = values[0] === 'on';
  return player.speechEnhancement(enable);
}

function bass(player: any, values: any[]): any {
  const level = parseInt(values[0], 10);
  return player.setBass(level);
}

function treble(player: any, values: any[]): any {
  const level = parseInt(values[0], 10);
  return player.setTreble(level);
}

export default function register(api: SonosApiLike): void {
  api.registerAction('nightmode', nightMode);
  api.registerAction('speechenhancement', speechEnhancement);
  api.registerAction('bass', bass);
  api.registerAction('treble', treble);
}
