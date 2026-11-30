import { fetchJson } from '../helpers/http-fetch.js';
import settings from '../../settings.js';
import { info, error } from '../logger.js';
import type { MusicServiceDef, MusicTrack, MusicTracksResult, SonosPlayer } from '../../types/index.js';

interface SpotifyRawTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

interface SpotifyItem {
  id: string;
  name: string;
  uri: string;
  album_type?: string;
  available_markets?: string[];
  artists?: Array<{ id: string; name: string }>;
}

interface SpotifySearchResponse {
  albums?: { items: SpotifyItem[] };
  artists?: { items: SpotifyItem[] };
  playlists?: { items: SpotifyItem[] };
  tracks?: { items: SpotifyItem[] };
}

let clientId = '';
let clientSecret = '';

if (settings.spotify) {
  clientId = settings.spotify.clientId || '';
  clientSecret = settings.spotify.clientSecret || '';
}

let clientToken: string | null = null;
let clientTokenExpiresAt = 0;

let sid = '';
let serviceType = '';
let accountSN: string | number = '';
let country = '';

const spotifyDef: MusicServiceDef = {
  country: '&market=',
  search: {
    album: 'https://api.spotify.com/v1/search?type=album&limit=1&q=',
    song: 'https://api.spotify.com/v1/search?type=track&limit=10&q=',
    station: 'https://api.spotify.com/v1/search?type=artist&limit=1&q=',
    playlist: 'https://api.spotify.com/v1/search?type=playlist&q=',
  },
  metastart: {
    album: '1004206cspotify%3aalbum%3a',
    song: '00032020spotify%3atrack%3a',
    station: '000c206cspotify:artistRadio%3a',
    playlist: '0004206cspotify%3aplaylist%3a',
  },
  parent: {
    collection: '10052064spotify%3aartist%3a',
    album: '00020000album:',
    song: '00020000track:',
    station: '00050064spotify%3aartist%3a',
    playlist: '00020000playlist:',
  },
  object: {
    album: 'container.album.musicAlbum',
    song: 'item.audioItem.musicTrack',
    station: 'item.audioItem.audioBroadcast.#artistRadio',
    playlist: 'container.playlistContainer',
  },

  service: setService,
  term: getSearchTerm,
  tracks: loadTracks,
  empty: isEmpty,
  metadata: getMetadata,
  urimeta: getURIandMetadata,
  headers: getTokenHeaders,
  authenticate: authenticateService,
  clearToken: clearAccessToken,
};

const toBase64 = (value: string): string => Buffer.from(value).toString('base64');

const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';

interface SpotifyTokenResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
}

const mapResponse = (response: SpotifyRawTokenResponse): SpotifyTokenResponse => ({
  accessToken: response.access_token,
  tokenType: response.token_type,
  expiresIn: response.expires_in,
});

const getHeaders = () => {
  info('authenticating spotify client', clientId);
  if (!clientId || !clientSecret) {
    throw new Error(
      'You are missing spotify clientId and secret in '
      + 'settings.json. Please read the README for instructions on how '
      + 'to generate and add them.'
    );
  }
  const authString = `${clientId}:${clientSecret}`;
  return {
    Authorization: `Basic ${toBase64(authString)}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  };
};

const auth = async (): Promise<SpotifyTokenResponse> => {
  try {
    const response = await fetchJson<SpotifyRawTokenResponse>(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: getHeaders(),
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
    });
    return mapResponse(response);
  } catch (err: unknown) {
    error(err);
    throw new Error(`Unable to authenticate Spotify with client id: ${clientId}`, { cause: err });
  }
};

function getTokenHeaders(): Record<string, string> | null {
  if (clientToken == null) {
    return null;
  }
  return {
    Authorization: `Bearer ${clientToken}`,
  };
}

function clearAccessToken(): void {
  clientToken = null;
  clientTokenExpiresAt = 0;
}

function authenticateService(): Promise<void> {
  if (clientToken && Date.now() < clientTokenExpiresAt) {
    return Promise.resolve();
  }

  return auth().then((response) => {
    const expiresInSecs = Number(response.expiresIn) || 3600;
    clientToken = response.accessToken;
    clientTokenExpiresAt = Date.now() + Math.max(0, expiresInSecs - 60) * 1000;
  });
}

function getURI(type: string, id: string): string {
  if (type === 'album') {
    return `x-rincon-cpcontainer:1004206c${id}?sid=${sid}&flags=8300&sn=${accountSN}`;
  }
  if (type === 'song') {
    return `x-sonos-spotify:spotify%3atrack%3a${id}?sid=${sid}&flags=8224&sn=${accountSN}`;
  }
  if (type === 'station') {
    return `x-sonosapi-radio:spotify%3aartistRadio%3a${id}?sid=${sid}&flags=8300&sn=${accountSN}`;
  }
  if (type === 'playlist') {
    return `x-rincon-cpcontainer:0006206c${id}`;
  }
  return '';
}

function getServiceToken(): string {
  return `SA_RINCON${serviceType}_X_#Svc${serviceType}-0-Token`;
}

function setService(player: SonosPlayer, _p_accountId: string, p_accountSN: string | number, p_country: string): void {
  sid = player.system.getServiceId('Spotify');
  serviceType = player.system.getServiceType('Spotify');
  accountSN = p_accountSN;
  country = p_country;
}

function getSearchTerm(_type: string, _term: string, artist: string, album: string, track: string): string {
  let newTerm = '';

  if (album !== '') {
    newTerm = `"album: ${album}"`;
  }
  if (artist !== '') {
    newTerm = `${newTerm} "artist: ${artist}"`;
  }
  if (track !== '') {
    newTerm = `${newTerm} "track: ${track}"`;
  }

  return encodeURIComponent(newTerm);
}

function getMetadata(type: string, id: string, name: string, title: string, parentUri?: string): string {
  const token = getServiceToken();
  const resolvedParentUri = parentUri || spotifyDef.parent[type] + name;
  const objectType = spotifyDef.object[type];

  const displayTitle = type !== 'station' ? '' : title;

  return `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/"><item id="${id}" parentID="${resolvedParentUri}" restricted="true"><dc:title>${displayTitle}</dc:title><upnp:class>object.${objectType}</upnp:class><desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">${token}</desc></item></DIDL-Lite>`;
}

function getURIandMetadata(type: string, resList: unknown): { uri: string; metadata: string } {
  const data = resList as SpotifySearchResponse;
  let items: SpotifyItem[] = [];

  if (type === 'album' && data.albums) {
    items = data.albums.items;
  } else if (type === 'station' && data.artists) {
    items = data.artists.items;
  } else if (type === 'playlist' && data.playlists) {
    items = data.playlists.items;
  }

  const Id = items[0].id;
  const Title = items[0].name + (type === 'station' ? ' Radio' : '');
  const MetadataID = spotifyDef.metastart[type] + encodeURIComponent(Id);
  const Name = type === 'album' || type === 'playlist' ? Title.toLowerCase() : Id;
  let parentUri = spotifyDef.parent[type] + Name;

  if (type === 'album' && items[0].album_type === 'compilation' && items[0].artists?.[0]) {
    parentUri = (spotifyDef.parent.compilation || spotifyDef.parent.collection) + items[0].artists[0].id;
  }

  return {
    metadata: getMetadata(type, MetadataID, Name, Title, parentUri),
    uri: getURI(type, encodeURIComponent(type === 'station' ? items[0].id : items[0].uri)),
  };
}

function loadTracks(_type: string, tracksJson: unknown): MusicTracksResult {
  const data = tracksJson as SpotifySearchResponse;
  const tracks: MusicTracksResult = {
    count: 0,
    isArtist: false,
    queueTracks: [],
  };

  const rawItems = data.tracks?.items ?? [];
  if (rawItems.length > 0) {
    tracks.queueTracks = rawItems.reduce((tracksArray: MusicTrack[], track) => {
      info(`got track ${track.name}`);
      if (
        !track.available_markets
        || track.available_markets.length === 0
        || track.available_markets.indexOf(country) !== -1
      ) {
        let skip = false;

        for (let j = 0; j < tracksArray.length && !skip; j++) {
          skip = track.name === tracksArray[j].trackName || track.name.indexOf('karaoke') >= 0;
        }

        if (!skip) {
          const metadataID = spotifyDef.metastart.song + encodeURIComponent(track.id);
          const metadata = getMetadata('song', metadataID, track.id, track.name);
          const uri = getURI('song', encodeURIComponent(track.id));

          tracksArray.push({
            trackName: track.name,
            artistName: track.artists && track.artists.length > 0 ? track.artists[0].name : '',
            uri,
            metadata,
          });
          tracks.count++;
        } else {
          info(`skipping track ${track.name}, ${track}`);
        }
      }
      return tracksArray;
    }, []);
  }

  return tracks;
}

function isEmpty(type: string, resList: unknown): boolean {
  const data = resList as SpotifySearchResponse;
  let count = 0;

  if (type === 'album') {
    count = data.albums?.items.length ?? 0;
  } else if (type === 'song') {
    count = data.tracks?.items.length ?? 0;
  } else if (type === 'station') {
    count = data.artists?.items.length ?? 0;
  } else if (type === 'playlist') {
    count = data.playlists?.items.length ?? 0;
  }

  return count === 0;
}

/** Spotify Web API search service definition with cached OAuth client-credentials authentication. */
export default spotifyDef;
