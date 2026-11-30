import { info } from '../logger.js';
import libraryDef from '../music_services/libraryDef.js';
import {
  executeMusicSearch,
  getMusicAccountInfo,
  getMusicService,
  VALID_MUSIC_SERVICES,
  VALID_MUSIC_TYPES,
} from '../music-search-service.js';
import type { MusicTrack, MusicTracksResult, SonosApiLike, SonosPlayer } from '../../types/index.js';

function shuffleInPlace<T>(items: T[]): T[] {
  let len = items.length;
  while (len) {
    const i = (Math.random() * len--) >>> 0;
    const temp = items[len];
    items[len] = items[i];
    items[i] = temp;
  }
  return items;
}

function loadTracks(
  player: SonosPlayer,
  service: string,
  type: string,
  tracksJson: unknown,
  searchType: 0 | 1 | 2
): MusicTracksResult {
  const tracks = getMusicService(service).tracks(type, tracksJson);

  if (service === 'library' && type === 'album') {
    tracks.isArtist = true;
  } else if (type !== 'album') {
    if (searchType === 0) {
      if (tracks.count > 1) {
        let artistCount = 1;
        let trackCount = 1;
        const artists = tracks.queueTracks.map((track) => track.artistName.toLowerCase()).sort();
        const songs = tracks.queueTracks.map((track) => track.trackName.toLowerCase()).sort();

        let prevArtist = artists[0];
        let prevTrack = songs[0];

        for (let i = 1; i < tracks.count; i++) {
          if (artists[i] !== prevArtist) {
            artistCount++;
            prevArtist = artists[i];
          }
          if (songs[i] !== prevTrack) {
            trackCount++;
            prevTrack = songs[i];
          }
        }
        tracks.isArtist = trackCount / artistCount > 2;
      }
    } else {
      tracks.isArtist = searchType === 2;
    }
  }

  if (tracks.isArtist && player.coordinator.state.playMode.shuffle) {
    shuffleInPlace(tracks.queueTracks);
  }

  return tracks;
}

async function musicSearch(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const service = String(values[0]).toLowerCase();
  const type = String(values[1]);
  const term = String(values[2]);
  const queueURI = 'x-rincon-queue:' + player.coordinator.uuid + '#0';

  if (!VALID_MUSIC_SERVICES.has(service)) {
    throw 'Invalid music service';
  }

  if (!VALID_MUSIC_TYPES.has(type)) {
    throw 'Invalid type ' + type;
  }

  if (service === 'library' && (type === 'load' || libraryDef.nolib())) {
    return libraryDef.load(player, type === 'load');
  }

  const { accountId, accountSN } = await getMusicAccountInfo(player, service);
  const { resList, searchType, country } = await executeMusicSearch(service, type, term);
  const serviceDef = getMusicService(service);
  serviceDef.service(player, accountId, accountSN, country);

  if (serviceDef.empty(type, resList)) {
    throw 'No matches were found';
  }

  if (type === 'station') {
    const UaM = serviceDef.urimeta(type, resList);
    await player.coordinator.setAVTransport(UaM.uri, UaM.metadata);
    return player.coordinator.play();
  }

  if ((type === 'album' || type === 'playlist') && service !== 'library') {
    const UaM = serviceDef.urimeta(type, resList);
    info('found metadata', UaM);

    await player.coordinator.clearQueue();
    await player.coordinator.setAVTransport(queueURI, '');
    await player.coordinator.addURIToQueue(UaM.uri, UaM.metadata, true, 1);
    return player.coordinator.play();
  }

  const tracks = loadTracks(player, service, type, resList, searchType);

  if (tracks.count === 0) {
    throw 'No matches were found';
  }

  if (tracks.isArtist) {
    await player.coordinator.clearQueue();
    await player.coordinator.setAVTransport(queueURI, '');
    info(`adding uri to queue: ${tracks.queueTracks[0].uri}`);
    await player.coordinator.addURIToQueue(
      tracks.queueTracks[0].uri,
      tracks.queueTracks[0].metadata,
      true,
      1
    );
    await player.coordinator.play();

    // XXX: don't await remaining tracks, it can take too long and time out Alexa skills
    void tracks.queueTracks.slice(1).reduce((promise: Promise<unknown>, track: MusicTrack, index: number) => {
      info(`adding uri to queue: ${track.uri}`);
      return promise.then(() =>
        player.coordinator.addURIToQueue(track.uri, track.metadata, true, index + 2)
      );
    }, Promise.resolve());
    return;
  }

  const queue = await player.coordinator.getQueue(0, 1);
  const empty = queue.length === 0;
  const nextTrackNo = empty ? 1 : player.coordinator.state.trackNo + 1;

  info(`adding uri to queue: ${tracks.queueTracks[0].uri}`);
  await player.coordinator.addURIToQueue(
    tracks.queueTracks[0].uri,
    tracks.queueTracks[0].metadata,
    true,
    nextTrackNo
  );
  await player.coordinator.setAVTransport(queueURI, '');
  if (!empty) {
    await player.coordinator.trackSeek(nextTrackNo);
  }
  return player.coordinator.play();
}

/** Registers the `musicsearch` Sonos action to search a music service and immediately queue/play results. */
export default function register(api: SonosApiLike): void {
  api.registerAction('musicsearch', musicSearch);
  libraryDef.read();
}
