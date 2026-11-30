import logger from '../logger.js';
import type { SonosApiLike, SonosDiscovery, SonosPlayer } from '../../types/index.js';

let pausedPlayers: string[] = [];

function pauseAll(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  logger.debug('pausing all players');
  const delayMins = Number(values[0]);

  if (delayMins > 0) {
    logger.debug('in', delayMins, 'minutes');
    setTimeout(() => {
      void doPauseAll(player.system);
    }, delayMins * 1000 * 60);
    return Promise.resolve();
  }

  return doPauseAll(player.system);
}

function resumeAll(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  logger.debug('resuming all players');
  const delayMins = Number(values[0]);

  if (delayMins > 0) {
    logger.debug('in', delayMins, 'minutes');
    setTimeout(() => {
      void doResumeAll(player.system);
    }, delayMins * 1000 * 60);
    return Promise.resolve();
  }

  return doResumeAll(player.system);
}

function doPauseAll(system: SonosDiscovery): Promise<unknown[]> {
  pausedPlayers = [];
  const promises = system.zones
    .filter((zone) => zone.coordinator.state.playbackState === 'PLAYING')
    .map((zone) => {
      pausedPlayers.push(zone.uuid);
      const player = system.getPlayerByUUID(zone.uuid);
      return player.pause();
    });
  return Promise.all(promises);
}

function doResumeAll(system: SonosDiscovery): Promise<unknown[]> {
  const promises = pausedPlayers.map((uuid) => {
    const player = system.getPlayerByUUID(uuid);
    return player.play();
  });

  // Clear the pauseState to prevent a second resume to raise hell
  pausedPlayers = [];

  return Promise.all(promises);
}

/** Registers the `pauseall` and `resumeall` Sonos system-wide playback actions. */
export default function register(api: SonosApiLike): void {
  api.registerAction('pauseall', pauseAll);
  api.registerAction('resumeall', resumeAll);
}
