import { fetchJson, fetchText, HttpError } from './helpers/http-fetch.js';
import { info, warn } from './logger.js';
import settings from '../settings.js';
import appleDef from './music_services/appleDef.js';
import spotifyDef from './music_services/spotifyDef.js';
import deezerDef from './music_services/deezerDef.js';
import libraryDef from './music_services/libraryDef.js';
import type { MusicServiceDef, SonosPlayer } from '../types/index.js';

const eliteDef = deezerDef.init(true);

/** Supported music service identifiers accepted by search actions. */
export const VALID_MUSIC_SERVICES = new Set(['apple', 'spotify', 'deezer', 'elite', 'library']);
/** Supported media search types accepted by search actions. */
export const VALID_MUSIC_TYPES = new Set(['album', 'song', 'station', 'load', 'playlist']);

const SERVICE_NAMES: Record<string, string> = {
  apple: 'Apple Music',
  spotify: 'Spotify',
  deezer: 'Deezer',
  elite: 'Deezer',
  library: 'Library',
};

let cachedCountry = 'US';

/** Sonos music service account identifiers parsed from `/status/accounts`. */
export interface MusicAccountInfo {
  accountId: string;
  accountSN: string | number;
}

/** Normalized query string and inferred search granularity returned by `parseSearchTerm`. */
export interface ParsedSearchTerm {
  newTerm: string;
  /** `0` = unspecified, `1` = track specified, `2` = artist specified. */
  searchType: 0 | 1 | 2;
}

/** Raw result envelope returned by `executeMusicSearch`. */
export interface MusicSearchExecutionResult {
  resList: unknown;
  searchType: 0 | 1 | 2;
  country: string;
}

/** Resolves the `MusicServiceDef` adapter for the given service identifier. */
export function getMusicService(service: string): MusicServiceDef {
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

function getServiceAccountSN(service: string): string | number {
  if (service === 'spotify' && settings.spotify?.accountSN !== undefined) {
    return settings.spotify.accountSN;
  }
  if (service === 'apple' && settings.apple?.accountSN !== undefined) {
    return settings.apple.accountSN;
  }
  if (service === 'deezer' && settings.deezer?.accountSN !== undefined) {
    return settings.deezer.accountSN;
  }
  if (service === 'elite' && settings.elite?.accountSN !== undefined) {
    return settings.elite.accountSN;
  }
  return 3;
}

/**
 * Queries the Sonos player's `/status/accounts` endpoint to extract the music service's
 * account ID and serial number, falling back to `settings[service].accountSN` when unavailable.
 */
export async function getMusicAccountInfo(player: SonosPlayer, service: string): Promise<MusicAccountInfo> {
  if (service === 'library') {
    return { accountId: '', accountSN: '' };
  }

  info('making request to ', player.baseUrl + '/status/accounts');
  const res = await fetchText(player.baseUrl + '/status/accounts');
  const actLoc = res.indexOf(player.system.getServiceType(SERVICE_NAMES[service]));

  if (actLoc !== -1) {
    const idLoc = res.indexOf('<UN>', actLoc) + 4;
    const snLoc = res.indexOf('SerialNum="', actLoc) + 11;

    const accountId = res.substring(idLoc, res.indexOf('</UN>', idLoc));
    const accountSN = res.substring(snLoc, res.indexOf('"', snLoc));
    return { accountId, accountSN };
  }

  warn('could not get accountSN, trying to get from settings');
  return { accountId: '', accountSN: getServiceAccountSN(service) };
}

/**
 * Parses a raw search term (optionally containing `artist:`, `album:`, and `track:` qualifiers)
 * into a service-specific query string and search type flag.
 */
export function parseSearchTerm(
  service: string,
  type: string,
  term: string,
  serviceDef: MusicServiceDef
): ParsedSearchTerm {
  const decodedTerm = decodeURIComponent(term);
  let newTerm: string;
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

  const searchType: 0 | 1 | 2 =
    type === 'song' ? (trackPos > -1 ? 1 : artistPos > -1 ? 2 : 0) : 0;

  return { newTerm, searchType };
}

/**
 * Authenticates with the music service and fetches JSON from `url`.
 * On HTTP `401`, invalidates cached credentials via `clearToken()`, re-authenticates, and retries once.
 */
export async function fetchWithAuthRetry(
  url: string,
  serviceDef: Pick<MusicServiceDef, 'authenticate' | 'headers' | 'clearToken'>
): Promise<unknown> {
  await serviceDef.authenticate();
  try {
    return await fetchJson(url, { headers: serviceDef.headers() });
  } catch (err) {
    if (err instanceof HttpError && err.statusCode === 401 && serviceDef.clearToken) {
      warn('Received HTTP 401 from music service, clearing cached token and retrying once');
      serviceDef.clearToken();
      await serviceDef.authenticate();
      return fetchJson(url, { headers: serviceDef.headers() });
    }
    throw err;
  }
}

/**
 * Executes a search query against the requested music service (or local library index)
 * and returns the raw response payload alongside inferred search metadata.
 */
export async function executeMusicSearch(
  service: string,
  type: string,
  term: string
): Promise<MusicSearchExecutionResult> {
  const serviceDef = getMusicService(service);
  const { newTerm, searchType } = parseSearchTerm(service, type, term, serviceDef);
  let url = serviceDef.search[type] + newTerm;

  if (service === 'library') {
    info(`library search url: ${url}`);
    return {
      resList: libraryDef.searchlib(type, newTerm),
      searchType,
      country: cachedCountry,
    };
  }

  if (serviceDef.country !== '') {
    if (cachedCountry === '') {
      const res = await fetchJson<{ country: string }>('http://ipinfo.io');
      cachedCountry = res.country;
    }
    url += serviceDef.country + cachedCountry;
  }

  info(`search url: ${url}`);
  const resList = await fetchWithAuthRetry(url, serviceDef);
  return { resList, searchType, country: cachedCountry };
}
