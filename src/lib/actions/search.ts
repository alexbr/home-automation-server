import request from 'request-promise';
import { info } from '../logger.js';
import appleDef from '../music_services/appleDef.js';
import spotifyDef from '../music_services/spotifyDef.js';
import deezerDef from '../music_services/deezerDef.js';
import libraryDef from '../music_services/libraryDef.js';
import type { MusicServiceDef, SonosApiLike } from '../../types/index.js';

const eliteDef = deezerDef.init(true);

const musicServices = new Set(['amazon', 'apple', 'spotify', 'deezer', 'elite', 'library']);
const serviceNames: Record<string, string> = {
  apple: 'Apple Music',
  spotify: 'Spotify',
  deezer: 'Deezer',
  elite: 'Deezer',
  amazon: 'Amazon',
  library: 'Library',
};
const musicTypes = new Set(['album', 'song', 'station', 'load', 'playlist']);

let country = 'US';
let accountId = '';
let accountSN = '';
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

async function getAccountId(player: any, service: string): Promise<void> {
  accountId = '';

  if (service !== 'library') {
    const request_ = { url: player.baseUrl + '/status/accounts', json: false };
    const res: string = await request(request_);
    const actLoc = res.indexOf(player.system.getServiceType(serviceNames[service]));
    if (actLoc !== -1) {
      const idLoc = res.indexOf('<UN>', actLoc) + 4;
      const snLoc = res.indexOf('SerialNum="', actLoc) + 11;

      accountId = res.substring(idLoc, res.indexOf('</UN>', idLoc));
      accountSN = res.substring(snLoc, res.indexOf('"', snLoc));
    }
  }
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

  if (decodedTerm.includes(':')) {
    let artist = '';
    let album = '';
    let track = '';

    const tokens = decodedTerm.split(' ');
    const fields = new Set(['artist', 'album', 'track', 'year']);
    let tokenIndex = 0;

    const accumulate = (): string => {
      let accumulated = '';

      while (tokenIndex < tokens.length) {
        const token = tokens[tokenIndex];
        const splitToken = token.split(':');

        if (splitToken.length > 1 && fields.has(splitToken[0].toLowerCase())) {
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

        switch (prefix) {
          case 'artist': {
            artistPos = tokenIndex;
            artist = (suffix + ' ' + accumulate()).trim();
            break;
          }
          case 'album': {
            album = (suffix + ' ' + accumulate()).trim();
            break;
          }
          case 'track': {
            trackPos = tokenIndex;
            track = (suffix + ' ' + accumulate()).trim();
            break;
          }
        }
      }
    }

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

function loadTracks(_player: any, service: string, type: string, tracksJson: any) {
  const tracks = getService(service).tracks(type, tracksJson);

  if (service === 'library' && type === 'album') {
    tracks.isArtist = true;
  } else if (type !== 'album') {
    tracks.isArtist = searchType === 2;
  }

  return tracks;
}

async function search(player: any, values: any[]): Promise<any> {
  const service = values[0];
  const type = values[1];
  const term = values[2];

  if (!musicServices.has(service)) {
    throw new Error('Invalid music service');
  }

  if (!musicTypes.has(type)) {
    throw new Error(`Invalid type ${type}`);
  }

  if (service === 'library' && (type === 'load' || libraryDef.nolib())) {
    return libraryDef.load(player, type === 'load');
  }

  await getAccountId(player, service);
  const resList = await doSearch(service, type, term);
  const serviceDef = getService(service);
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
  return loadTracks(player, service, type, resList);
}

export default function register(api: SonosApiLike): void {
  api.registerAction('search', search);
  libraryDef.read();
}
