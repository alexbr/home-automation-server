import logger from '../logger.js';
import type { SonosApiLike } from '../../types/index.js';

const lockVolumes: Record<string, number> = {};

function lockvolumes(player: any): Promise<void> {
  logger.debug('locking volumes');
  const system = player.system;

  system.players.forEach((p: any) => {
    lockVolumes[p.uuid] = p.state.volume;
  });

  system.removeListener('volume-change', restrictVolume);
  system.on('volume-change', restrictVolume);
  return Promise.resolve();
}

function unlockvolumes(player: any): Promise<void> {
  logger.debug('unlocking volumes');
  const system = player.system;
  system.removeListener('volume-change', restrictVolume);
  return Promise.resolve();
}

function restrictVolume(this: any, info: { uuid: string }): any {
  logger.debug(`should revert volume to ${lockVolumes[info.uuid]}`);
  const player = this.getPlayerByUUID(info.uuid);
  if (player.state.volume !== lockVolumes[info.uuid]) {
    return player.setVolume(lockVolumes[info.uuid]);
  }
}

export default function register(api: SonosApiLike): void {
  api.registerAction('lockvolumes', lockvolumes);
  api.registerAction('unlockvolumes', unlockvolumes);
}
