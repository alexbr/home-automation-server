import logger from '../logger.js';
import type { SonosApiLike, SonosDiscovery, SonosPlayer, SonosVolumeChangeEvent } from '../../types/index.js';

const lockVolumes: Record<string, number> = {};

function lockvolumes(player: SonosPlayer): Promise<void> {
  logger.debug('locking volumes');
  const system = player.system;

  system.players.forEach((p) => {
    lockVolumes[p.uuid] = p.state.volume;
  });

  system.removeListener('volume-change', restrictVolume);
  system.on('volume-change', restrictVolume);
  return Promise.resolve();
}

function unlockvolumes(player: SonosPlayer): Promise<void> {
  logger.debug('unlocking volumes');
  const system = player.system;
  system.removeListener('volume-change', restrictVolume);
  return Promise.resolve();
}

function restrictVolume(this: SonosDiscovery, info: SonosVolumeChangeEvent): Promise<unknown> | undefined {
  logger.debug(`should revert volume to ${lockVolumes[info.uuid]}`);
  const player = this.getPlayerByUUID(info.uuid);
  if (player.state.volume !== lockVolumes[info.uuid]) {
    return player.setVolume(lockVolumes[info.uuid]);
  }
  return undefined;
}

/** Registers the `lockvolumes` and `unlockvolumes` Sonos actions to freeze or restore player volumes. */
export default function register(api: SonosApiLike): void {
  api.registerAction('lockvolumes', lockvolumes);
  api.registerAction('unlockvolumes', unlockvolumes);
}
