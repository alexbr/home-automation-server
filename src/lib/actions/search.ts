import libraryDef from '../music_services/libraryDef.js';
import {
  executeMusicSearch,
  getMusicAccountInfo,
  getMusicService,
  VALID_MUSIC_SERVICES,
  VALID_MUSIC_TYPES,
} from '../music-search-service.js';
import type { MusicTracksResult, SonosApiLike, SonosPlayer } from '../../types/index.js';

function loadTracks(service: string, type: string, tracksJson: unknown, searchType: 0 | 1 | 2): MusicTracksResult {
  const tracks = getMusicService(service).tracks(type, tracksJson);

  if (service === 'library' && type === 'album') {
    tracks.isArtist = true;
  } else if (type !== 'album') {
    tracks.isArtist = searchType === 2;
  }

  return tracks;
}

async function search(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const service = String(values[0]).toLowerCase();
  const type = String(values[1]);
  const term = String(values[2]);

  if (!VALID_MUSIC_SERVICES.has(service)) {
    throw new Error('Invalid music service');
  }

  if (!VALID_MUSIC_TYPES.has(type)) {
    throw new Error(`Invalid type ${type}`);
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

  if (type === 'station' || ((type === 'album' || type === 'playlist') && service !== 'library')) {
    const uM = serviceDef.urimeta(type, resList);
    return {
      isUriAndMetadata: true,
      uriAndMetadata: uM,
    };
  }

  return loadTracks(service, type, resList, searchType);
}

/** Registers the `search` Sonos action to query a music service and return matching tracks without queuing them. */
export default function register(api: SonosApiLike): void {
  api.registerAction('search', search);
  libraryDef.read();
}
