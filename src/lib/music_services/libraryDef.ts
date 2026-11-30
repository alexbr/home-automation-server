import Fuse from 'fuse.js';
import { writeFile, readFile } from 'fs';
import { join } from 'path';
import settings from '../../settings.js';
import logger from '../logger.js';
import type {
  MusicServiceDef,
  MusicTrack,
  MusicTracksResult,
  SonosBrowseResult,
  SonosPlayer,
} from '../../types/index.js';

const libraryPath = join(settings.cacheDir, 'library.json');

const randomQueueLimit: number =
  settings.library && settings.library.randomQueueLimit !== undefined
    ? settings.library.randomQueueLimit
    : 50;

const currentLibVersion = 1.4;

interface LibraryTrackItem extends MusicTrack {
  artistTrackSearch: string;
  artistAlbumSearch: string;
  albumName: string;
  albumTrackNumber: number;
}

interface MusicLibraryData {
  version: number;
  tracks: {
    items: LibraryTrackItem[];
    startIndex: number;
    numberReturned: number;
    totalMatches: number;
  };
}

let musicLibrary: MusicLibraryData | null = null;
let fuzzyTracks: Fuse<LibraryTrackItem> | null = null;
let fuzzyAlbums: Fuse<LibraryTrackItem> | null = null;
let isLoading = false;

/** Extended `MusicServiceDef` for fuzzy-searching the local Sonos music library cache. */
export interface LibraryServiceDef extends MusicServiceDef {
  token: string;
  /** Returns `true` if the local music library has not been loaded into memory yet. */
  nolib: () => boolean;
  /** Reads the cached `library.json` from disk and initializes Fuse search indexes. */
  read: () => void;
  /** Browses the Sonos library (when `load` is `true` or uncached) and rebuilds Fuse search indexes. */
  load: (player: SonosPlayer | null, load: boolean) => Promise<string>;
  /** Performs a fuzzy album or track search against the in-memory library index. */
  searchlib: (type: string, term: string) => LibraryTrackItem[];
}

const libraryDef: LibraryServiceDef = {
  country: '',
  search: {
    album: '',
    song: '',
    station: '',
  },
  metastart: {
    album: 'S:',
    song: 'S:',
    station: '',
  },
  parent: {
    album: 'A:ALBUMARTIST/',
    song: 'A:ALBUMARTIST/',
    station: '',
  },
  object: {
    album: 'item.audioItem.musicTrack',
    song: 'item.audioItem.musicTrack',
    station: '',
  },
  token: 'RINCON_AssociatedZPUDN',

  service: setService,
  term: getSearchTerm,
  tracks: loadTracks,
  nolib: libIsEmpty,
  read: readLibrary,
  load: loadLibrarySearch,
  searchlib: searchLibrary,
  empty: isEmpty,
  metadata: getMetadata,
  urimeta: getURIandMetadata,
  headers: getTokenHeaders,
  authenticate: authenticateService,
};

function getTokenHeaders(): null {
  return null;
}

function authenticateService(): Promise<void> {
  return Promise.resolve();
}

function setService(_player: SonosPlayer, _p_accountId: string, _p_accountSN: string | number, _p_country: string): void {}

function getSearchTerm(type: string, _term: string, artist: string, album: string, track: string): string {
  let newTerm = artist;

  if (newTerm !== '' && (artist !== '' || track !== '')) {
    newTerm += ' ';
  }
  newTerm += type === 'album' ? album : track;

  return newTerm;
}

function getMetadata(type: string, id: string, name: string): string {
  const token = libraryDef.token;
  const parentUri = libraryDef.parent[type] + name;
  const objectType = libraryDef.object[type];

  return `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"
          xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">
          <item id="${id}" parentID="${parentUri}" restricted="true"><dc:title></dc:title><upnp:class>object.${objectType}</upnp:class>
          <desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">${token}</desc></item></DIDL-Lite>`;
}

function getURIandMetadata(_type: string, resList: unknown): { uri: string; metadata: string } {
  const list = resList as LibraryTrackItem[];
  return { uri: list[0].uri, metadata: list[0].metadata };
}

function loadTracks(type: string, tracksJson: unknown): MusicTracksResult {
  const items = tracksJson as LibraryTrackItem[];
  const tracks: MusicTracksResult = {
    count: 0,
    isArtist: false,
    queueTracks: [],
  };

  if (items.length > 0) {
    const albumName = items[0].albumName;

    tracks.queueTracks = items.reduce((tracksArray: MusicTrack[], track) => {
      if (tracks.count < randomQueueLimit) {
        let skip = false;

        if (type === 'song') {
          for (let j = 0; j < tracksArray.length && !skip; j++) {
            skip = track.trackName === tracksArray[j].trackName;
          }
        } else {
          skip = track.albumName !== albumName;
        }
        if (!skip) {
          tracksArray.push({
            trackName: track.trackName,
            artistName: track.artistName,
            albumTrackNumber: track.albumTrackNumber,
            uri: track.uri,
            metadata: track.metadata,
          });
          tracks.count++;
        }
      }
      return tracksArray;
    }, []);
  }

  if (type === 'album') {
    tracks.queueTracks.sort((a, b) => {
      if (a.artistName !== b.artistName) {
        return a.artistName > b.artistName ? 1 : -1;
      }
      return (a.albumTrackNumber || 0) - (b.albumTrackNumber || 0);
    });
  }

  return tracks;
}

function libIsEmpty(): boolean {
  return musicLibrary == null;
}

function loadFuse(items: LibraryTrackItem[], fuzzyKeys: string[]): Promise<Fuse<LibraryTrackItem>> {
  return Promise.resolve(
    new Fuse(items, { keys: fuzzyKeys, threshold: 0.2, distance: 5, maxPatternLength: 100 })
  );
}

function isFinished(chunk: { startIndex: number; numberReturned: number; totalMatches: number }): boolean {
  return chunk.startIndex + chunk.numberReturned >= chunk.totalMatches;
}

async function loadLibrary(player: SonosPlayer | null): Promise<MusicLibraryData | string | undefined> {
  if (isLoading) {
    return 'Loading';
  }
  if (!player) {
    return undefined;
  }
  logger.info('Loading Library');
  isLoading = true;

  const library: MusicLibraryData = {
    version: currentLibVersion,
    tracks: {
      items: [],
      startIndex: 0,
      numberReturned: 0,
      totalMatches: 1,
    },
  };

  const result = library.tracks;

  const getChunk = (chunk: SonosBrowseResult): Promise<MusicLibraryData> => {
    chunk.items.forEach((item) => {
      if (item.uri !== undefined && item.artist !== undefined && item.album !== undefined) {
        const metadataID = libraryDef.metastart.song + item.uri.substring(item.uri.indexOf(':') + 1);
        const metadata = getMetadata(
          'song',
          metadataID,
          encodeURIComponent(item.artist) + '/' + encodeURIComponent(item.album)
        );
        result.items.push({
          artistTrackSearch: item.artist + ' ' + item.title,
          artistAlbumSearch: item.artist + ' ' + item.album,
          trackName: item.title,
          artistName: item.artist,
          albumName: item.album,
          albumTrackNumber: item.albumTrackNumber,
          uri: item.uri,
          metadata,
        });
      }
    });

    result.numberReturned += chunk.numberReturned;
    result.totalMatches = chunk.totalMatches;
    logger.info(`Tracks returned: ${result.numberReturned}, Total matches: ${result.totalMatches}`);

    if (isFinished(chunk)) {
      return new Promise((resolve, reject) => {
        writeFile(libraryPath, JSON.stringify(library), (err) => {
          isLoading = false;
          if (err) {
            console.log('ERROR: ' + JSON.stringify(err));
            return reject(err);
          }
          return resolve(library);
        });
      });
    }

    return player.browse('A:TRACKS', chunk.startIndex + chunk.numberReturned, 0).then(getChunk);
  };

  try {
    const initialChunk: SonosBrowseResult = {
      items: [],
      startIndex: 0,
      numberReturned: 0,
      totalMatches: 1,
    };
    return await getChunk(initialChunk);
  } catch (err) {
    logger.error('Error when recursively trying to load library using browse()', err);
    return undefined;
  }
}

async function loadLibrarySearch(player: SonosPlayer | null, load: boolean): Promise<string> {
  if (load || musicLibrary == null) {
    const result = await loadLibrary(player);
    if (result && typeof result !== 'string') {
      musicLibrary = result;
    }
    if (!musicLibrary) {
      return 'Library failed to load';
    }
    fuzzyTracks = await loadFuse(musicLibrary.tracks.items, ['artistTrackSearch', 'artistName', 'trackName']);
    fuzzyAlbums = await loadFuse(musicLibrary.tracks.items, ['artistAlbumSearch', 'albumName', 'artistName']);
    return 'Library and search loaded';
  }

  fuzzyTracks = await loadFuse(musicLibrary.tracks.items, ['artistTrackSearch', 'artistName', 'trackName']);
  fuzzyAlbums = await loadFuse(musicLibrary.tracks.items, ['artistAlbumSearch', 'albumName', 'artistName']);
  return 'Library search loaded';
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = items.slice();
  let len = arr.length;
  while (len) {
    const i = (Math.random() * len--) >>> 0;
    const temp = arr[len];
    arr[len] = arr[i];
    arr[i] = temp;
  }
  return arr;
}

function searchLibrary(type: string, term: string): LibraryTrackItem[] {
  const decodedTerm = decodeURIComponent(term);
  if (type === 'album') {
    return fuzzyAlbums ? fuzzyAlbums.search(decodedTerm) : [];
  }
  return fuzzyTracks ? shuffleArray(fuzzyTracks.search(decodedTerm)).slice(0, randomQueueLimit) : [];
}

function isEmpty(_type: string, resList: unknown): boolean {
  return (resList as LibraryTrackItem[]).length === 0;
}

function handleLibrary(err: NodeJS.ErrnoException | null, data: Buffer): void {
  if (!err) {
    musicLibrary = JSON.parse(data.toString('utf8')) as MusicLibraryData;
    if (musicLibrary.version === undefined || musicLibrary.version < currentLibVersion) {
      musicLibrary = null;
    }
    if (musicLibrary != null) {
      void loadLibrarySearch(null, false);
    }
  }
}

function readLibrary(): void {
  readFile(libraryPath, handleLibrary);
}

export default libraryDef;
