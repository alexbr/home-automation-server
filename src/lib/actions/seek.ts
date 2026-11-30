import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function timeSeek(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  return player.coordinator.timeSeek(String(values[0]));
}

function trackSeek(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  return player.coordinator.trackSeek(Number(values[0]));
}

/** Registers the `timeseek`, `trackseek`, and deprecated `seek` Sonos playback seek actions. */
export default function register(api: SonosApiLike): void {
  api.registerAction('seek', timeSeek); // deprecated
  api.registerAction('timeseek', timeSeek);
  api.registerAction('trackseek', trackSeek);
}
