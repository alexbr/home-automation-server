import logger from '../logger.js';
import type { SonosApiLike } from '../../types/index.js';

let pausedPlayers: string[] = [];

function pauseAll(player: any, values: any[]): Promise<any> {
  logger.debug('pausing all players');

  if (values[0] && values[0] > 0) {
    logger.debug('in', values[0], 'minutes');
    setTimeout(() => {
      doPauseAll(player.system);
    }, values[0] * 1000 * 60);
    return Promise.resolve();
  }

  return doPauseAll(player.system);
}

function resumeAll(player: any, values: any[]): Promise<any> {
  logger.debug('resuming all players');

  if (values[0] && values[0] > 0) {
    logger.debug('in', values[0], 'minutes');
    setTimeout(() => {
      doResumeAll(player.system);
    }, values[0] * 1000 * 60);
    return Promise.resolve();
  }

  return doResumeAll(player.system);
}

function doPauseAll(system: any): Promise<any[]> {
  pausedPlayers = [];
  const promises = system.zones
    .filter((zone: any) => zone.coordinator.state.playbackState === 'PLAYING')
    .map((zone: any) => {
      pausedPlayers.push(zone.uuid);
      const player = system.getPlayerByUUID(zone.uuid);
      return player.pause();
    });
  return Promise.all(promises);
}

function doResumeAll(system: any): Promise<any[]> {
  const promises = pausedPlayers.map((uuid) => {
    const player = system.getPlayerByUUID(uuid);
    return player.play();
  });

  // Clear the pauseState to prevent a second resume to raise hell
  pausedPlayers = [];

  return Promise.all(promises);
}

export default function register(api: SonosApiLike): void {
  api.registerAction('pauseall', pauseAll);
  api.registerAction('resumeall', resumeAll);
}
