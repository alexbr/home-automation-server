import type { SonosApiLike } from '../../types/index.js';

function timeSeek(player: any, values: any[]): any {
  return player.coordinator.timeSeek(values[0]);
}

function trackSeek(player: any, values: any[]): any {
  return player.coordinator.trackSeek(Number(values[0]));
}

export default function register(api: SonosApiLike): void {
  api.registerAction('seek', timeSeek); // deprecated
  api.registerAction('timeseek', timeSeek);
  api.registerAction('trackseek', trackSeek);
}
