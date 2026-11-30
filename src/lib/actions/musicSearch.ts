import request from 'request-promise';
import { info, warn } from '../logger.js';
import settings from '../../settings.js';
import appleDef from '../music_services/appleDef.js';
import spotifyDef from '../music_services/spotifyDef.js';
import deezerDef from '../music_services/deezerDef.js';
import libraryDef from '../music_services/libraryDef.js';
import type { MusicServiceDef, MusicTrack, SonosApiLike } from '../../types/index.js';

const eliteDef = deezerDef.init(true);

const musicServices = ['apple', 'spotify', 'deezer', 'elite', 'library'];
const serviceNames: Record<string, string> = {
  apple: 'Apple Music',
  spotify: 'Spotify',
  deezer: 'Deezer',
  elite: 'Deezer',
  library: 'Library',
};
const musicTypes = ['album', 'song', 'station', 'load', 'playlist'];

let country = 'US';
let accountId = '';
let accountSN: string | number = '';
let searchType = 0;

function getService(service: string): MusicServiceDef {
  if (service === 'apple') {
    return appleDef;
  }
  if (service === 'spotify') {
    return spotifyDef;
  }
  if (service === 'deezer') {
    return deezerDef;
  }
  if (service === 'elite') {
    return eliteDef;
  }
  return libraryDef;
}

function getAccountId(player: any, service: string): Promise<{ accountId: string; accountSN: string | number } | void> {
  accountId = '';

  if (service !== 'library') {
    info('making request to ', player.baseUrl + '/status/accounts');
    return request({
      url: player.baseUrl + '/status/accounts',
      json: false,
    }).then((res: string) => {
      const actLoc = res.indexOf(player.system.getServiceType(serviceNames[service]));

      if (actLoc !== -1) {
        const idLoc = res.indexOf('<UN>', actLoc) + 4;
        const snLoc = res.indexOf('SerialNum="', actLoc) + 11;

        accountId = res.substring(idLoc, res.indexOf('</UN>', idLoc));
        accountSN = res.substring(snLoc, res.indexOf('"', snLoc));
      } else {
        warn('could not get accountSN, trying to get from settings');
        accountSN = settings[service] ? settings[service].accountSN : 3;
      }

      return { accountId, accountSN };
    });
  }

  return Promise.resolve();
}

function getRequestOptions(serviceDef: MusicServiceDef, url: string) {
  const headers = serviceDef.headers();
  return {
    url,
    json: true,
    headers,
  };
}

async function doSearch(service: string, type: string, term: string): Promise<any> {
  const serviceDef = getService(service);
  let url = serviceDef.search[type];
  const authenticate = serviceDef.authenticate;

  const decodedTerm = decodeURIComponent(term);

  let newTerm = '';
  let trackPos = -1;
  let artistPos = -1;

  if (decodedTerm.indexOf(':') > -1) {
    let artist = '';
    let album = '';
    let track = '';

    const tokens = decodedTerm.split(' ');
    const fields = ['artist', 'album', 'track', 'year'];
    let tokenIndex = 0;

    const accumulate = (): string => {
      let accumulated = '';

      while (tokenIndex < tokens.length) {
        const token = tokens[tokenIndex];
        const splitToken = token.split(':');

        if (splitToken.length > 1 && fields.indexOf(splitToken[0].toLowerCase()) > -1) {
          break;
        }

        accumulated += tokens[tokenIndex] + ' ';
        tokenIndex++;
      }

      return accumulated.trim();
    };

    while (tokenIndex < tokens.length) {
      const token = tokens[tokenIndex++];
      const splitToken = token.split(':');

      if (splitToken.length > 1) {
        const prefix = splitToken[0].toLowerCase();
        const suffix = splitToken[1];

        if (prefix === 'artist') {
          artistPos = tokenIndex;
          artist = (suffix + ' ' + accumulate()).trim();
        } else if (prefix === 'album') {
          album = (suffix + ' ' + accumulate()).trim();
        } else if (prefix === 'track') {
          trackPos = tokenIndex;
          track = (suffix + ' ' + accumulate()).trim();
        }
      }
    }

    info(`type: ${type}, term: ${decodedTerm}, artist: ${artist}, album: ${album}, track: ${track}`);

    newTerm = serviceDef.term(type, decodedTerm, artist, album, track);
  } else {
    newTerm = service === 'library' ? decodedTerm : encodeURIComponent(decodedTerm);
  }

  if (type === 'song') {
    searchType = trackPos > -1 ? 1 : artistPos > -1 ? 2 : 0;
  }

  url += newTerm;

  if (service === 'library') {
    info(`library search url: ${url}`);
    return libraryDef.searchlib(type, newTerm);
  }

  if (serviceDef.country !== '' && country === '') {
    const res = await request({ url: 'http://ipinfo.io', json: true });
    country = res.country;
    url += serviceDef.country + country;
    info(`ipinfo search url: ${url}`);
    await authenticate();
    return request(getRequestOptions(serviceDef, url));
  }

  if (serviceDef.country !== '') {
    url += serviceDef.country + country;
  }
  info(`search url: ${url}`);
  await authenticate();
  return request(getRequestOptions(serviceDef, url));
}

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

function loadTracks(player: any, service: string, type: string, tracksJson: any) {
  const tracks = getService(service).tracks(type, tracksJson);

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

function musicSearch(player: any, values: any[]): Promise<any> {
  const service = String(values[0]).toLowerCase();
  const type = values[1];
  const term = values[2];
  const queueURI = 'x-rincon-queue:' + player.coordinator.uuid + '#0';

  if (musicServices.indexOf(service) === -1) {
    return Promise.reject('Invalid music service');
  }

  if (musicTypes.indexOf(type) === -1) {
    return Promise.reject('Invalid type ' + type);
  }

  if (service === 'library' && (type === 'load' || libraryDef.nolib())) {
    return libraryDef.load(player, type === 'load');
  }

  return getAccountId(player, service)
    .then(() => doSearch(service, type, term))
    .then((resList) => {
      const serviceDef = getService(service);
      serviceDef.service(player, accountId, accountSN, country);

      if (serviceDef.empty(type, resList)) {
        return Promise.reject('No matches were found');
      }

      if (type === 'station') {
        const UaM = serviceDef.urimeta(type, resList);

        return player.coordinator.setAVTransport(UaM.uri, UaM.metadata).then(() => player.coordinator.play());
      }

      if ((type === 'album' || type === 'playlist') && service !== 'library') {
        const UaM = serviceDef.urimeta(type, resList);
        info('found metadata', UaM);

        return player.coordinator
          .clearQueue()
          .then(() => player.coordinator.setAVTransport(queueURI, ''))
          .then(() => player.coordinator.addURIToQueue(UaM.uri, UaM.metadata, true, 1))
          .then(() => player.coordinator.play());
      }

      const tracks = loadTracks(player, service, type, resList);

      if (tracks.count === 0) {
        return Promise.reject('No matches were found');
      }

      if (tracks.isArtist) {
        return player.coordinator
          .clearQueue()
          .then(() => player.coordinator.setAVTransport(queueURI, ''))
          .then(() => {
            info(`adding uri to queue: ${tracks.queueTracks[0].uri}`);
            return player.coordinator.addURIToQueue(
              tracks.queueTracks[0].uri,
              tracks.queueTracks[0].metadata,
              true,
              1
            );
          })
          .then(() => player.coordinator.play())
          .then(() => {
            // XXX: don't return this promise, it will generally take
            // too long and alexa skills will timeout
            tracks.queueTracks.slice(1).reduce((promise: Promise<any>, track: MusicTrack, index: number) => {
              info(`adding uri to queue: ${track.uri}`);
              return promise.then(() =>
                player.coordinator.addURIToQueue(track.uri, track.metadata, true, index + 2)
              );
            }, Promise.resolve());
          });
      }

      let empty = false;
      let nextTrackNo = 0;

      return player.coordinator
        .getQueue(0, 1)
        .then((queue: any[]) => {
          empty = queue.length === 0;
          nextTrackNo = empty ? 1 : player.coordinator.state.trackNo + 1;
        })
        .then(() => {
          info(`adding uri to queue: ${tracks.queueTracks[0].uri}`);
          return player.coordinator.addURIToQueue(
            tracks.queueTracks[0].uri,
            tracks.queueTracks[0].metadata,
            true,
            nextTrackNo
          );
        })
        .then(() => player.coordinator.setAVTransport(queueURI, ''))
        .then(() => {
          if (!empty) {
            return player.coordinator.trackSeek(nextTrackNo);
          }
          return Promise.resolve();
        })
        .then(() => player.coordinator.play());
    });
}

export default function register(api: SonosApiLike): void {
  api.registerAction('musicsearch', musicSearch);
  libraryDef.read();
}
