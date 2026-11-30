import logger from '../logger.js';
import isRadioOrLineIn from './is-radio-or-line-in.js';

interface BackupPreset {
  players: Array<{ roomName: string; volume: number }>;
  state: string;
  uri: string;
  metadata: string;
  playMode: { repeat: unknown };
  trackNo?: number;
  elapsedTime?: number;
}

function saveAll(system: any): BackupPreset[] {
  const backupPresets: BackupPreset[] = system.zones.map((zone: any) => {
    const coordinator = zone.coordinator;
    const state = coordinator.state;
    const preset: BackupPreset = {
      players: [{ roomName: coordinator.roomName, volume: state.volume }],
      state: state.playbackState,
      uri: coordinator.avTransportUri,
      metadata: coordinator.avTransportUriMetadata,
      playMode: {
        repeat: state.playMode.repeat,
      },
    };

    if (!isRadioOrLineIn(preset.uri)) {
      preset.trackNo = state.trackNo;
      preset.elapsedTime = state.elapsedTime;
    }

    zone.members.forEach((player: any) => {
      if (coordinator.uuid !== player.uuid) {
        preset.players.push({ roomName: player.roomName, volume: player.state.volume });
      }
    });

    return preset;
  });

  logger.trace('backup presets', backupPresets);
  return backupPresets.sort((a, b) => b.players.length - a.players.length);
}

function announcePreset(system: any, uri: string, preset: any, duration: number): Promise<void> {
  let abortTimer: ReturnType<typeof setTimeout> | undefined;

  const backupPresets = saveAll(system);

  const simplifiedPreset = {
    uri,
    players: preset.players,
    playMode: preset.playMode,
    pauseOthers: true,
    state: 'STOPPED',
  };

  function hasReachedCorrectTopology(zones: any[]): boolean {
    return zones.some(
      (group) =>
        group.members.length === preset.players.length
        && group.coordinator.roomName === preset.players[0].roomName
    );
  }

  const oneGroupPromise = new Promise<void>((resolve) => {
    const onTopologyChanged = (topology: any[]) => {
      if (hasReachedCorrectTopology(topology)) {
        resolve();
        return;
      }
      system.once('topology-change', onTopologyChanged);
    };

    system.once('topology-change', onTopologyChanged);
  });

  const restoreTimeout = duration + 2000;
  const coordinator = system.getPlayer(preset.players[0].roomName);
  return system
    .applyPreset(simplifiedPreset)
    .then(() => {
      if (hasReachedCorrectTopology(system.zones)) {
        return;
      }
      return oneGroupPromise;
    })
    .then(() => {
      coordinator.play();
      return new Promise<void>((resolve) => {
        const transportChange = (state: any) => {
          logger.debug(`Player changed to state ${state.playbackState}`);
          if (state.playbackState === 'STOPPED') {
            resolve();
            return;
          }

          coordinator.once('transport-state', transportChange);
        };
        setTimeout(() => {
          coordinator.once('transport-state', transportChange);
        }, duration / 2);
        logger.debug(`Setting restore timer for ${restoreTimeout} ms`);
        abortTimer = setTimeout(resolve, restoreTimeout);
      });
    })
    .then(() => {
      if (abortTimer) {
        clearTimeout(abortTimer);
      }
    })
    .then(() => {
      return backupPresets.reduce((promise: Promise<any>, backup) => {
        logger.trace('Restoring preset', backup);
        return promise.then(() => system.applyPreset(backup));
      }, Promise.resolve());
    })
    .catch((err: any) => {
      logger.error(err.stack);
      throw err;
    });
}

export default announcePreset;
