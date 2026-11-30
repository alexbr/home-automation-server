import { info } from '../logger.js';
import libraryDef from '../music_services/libraryDef.js';
import type { MusicTrack, SonosApiLike, SonosPlayer } from '../../types/index.js';

function playTrack(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const track = values[0] as MusicTrack;
  const queueURI = `x-rincon-queue:${player.coordinator.uuid}#0`;
  let empty = false;
  let nextTrackNo = 0;

  return player.coordinator
    .getQueue(0, 1)
    .then((queue) => {
      empty = queue.length === 0;
      nextTrackNo = empty ? 1 : player.coordinator.state.trackNo + 1;
    })
    .then(() => {
      info(`adding uri to queue ${track.uri}`);
      return player.coordinator.addURIToQueue(track.uri, track.metadata, true, nextTrackNo);
    })
    .then(() => player.coordinator.setAVTransport(queueURI, ''))
    .then(() => {
      if (!empty) {
        return player.coordinator.trackSeek(nextTrackNo);
      }
      return Promise.resolve();
    })
    .then(() => player.coordinator.play());
}

/** Registers the `playtrack` Sonos action to play a single pre-resolved {@link MusicTrack}. */
export default function register(api: SonosApiLike): void {
  api.registerAction('playtrack', playTrack);
  libraryDef.read();
}
