import type { MusicServiceDef, MusicTrack } from '../../types/index.js';

let sid = '';
let serviceType = '';
let accountId = '';
let accountSN: string | number = '';
let country = '';

export interface DeezerServiceDef extends MusicServiceDef {
  song?: string;
  init: (flacOn: boolean) => DeezerServiceDef;
}

const deezerDef: DeezerServiceDef = {
  country: '',
  search: {
    album: 'https://api.deezer.com/search?limit=1&q=album:',
    song: 'https://api.deezer.com/search?limit=50&q=',
    station: 'https://api.deezer.com/search?limit=1&q=artist:',
  },
  metastart: {
    album: '0004006calbum-',
    song: '00032020tr%3a',
    station: '000c0068radio-artist-',
  },
  parent: {
    album: '00020000search-album:',
    song: '00020000search-track:',
    station: '00050064artist-',
  },
  object: {
    album: 'container.album.musicAlbum.#DEFAULT',
    song: 'item.audioItem.musicTrack.#DEFAULT',
    station: 'item.audioItem.audioBroadcast.#DEFAULT',
  },

  init(flacOn: boolean) {
    this.song = flacOn ? '00032020tr-flac%3a' : '00032020tr%3a';
    return this;
  },
  service: setService,
  term: getSearchTerm,
  tracks: loadTracks,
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

function getURI(type: string, id: string): string {
  if (type === 'album') {
    return `x-rincon-cpcontainer:0004006calbum-${id}`;
  }
  if (type === 'song') {
    return `x-sonos-http:tr%3a${id}.mp3?sid=${sid}&flags=8224&sn=${accountSN}`;
  }
  if (type === 'station') {
    return `x-sonosapi-radio:radio-artist-${id}?sid=${sid}&flags=104&sn=${accountSN}`;
  }
  return '';
}

function getServiceToken(): string {
  return `SA_RINCON${serviceType}_${accountId}`;
}

function setService(player: any, p_accountId: string, p_accountSN: string | number, p_country: string): void {
  sid = player.system.getServiceId('Deezer');
  serviceType = player.system.getServiceType('Deezer');
  accountId = p_accountId;
  accountSN = p_accountSN;
  country = p_country;
  void country;
}

function getSearchTerm(_type: string, _term: string, artist: string, album: string, track: string): string {
  let newTerm = '';

  if (album !== '') {
    newTerm = album + ' ';
  }
  if (artist !== '') {
    newTerm += 'artist:' + artist + (track !== '' ? ' ' : '');
  }
  if (track !== '') {
    newTerm += 'track:' + track;
  }
  newTerm = encodeURIComponent(newTerm);

  return newTerm;
}

function getMetadata(type: string, id: string, name: string, title: string): string {
  const token = getServiceToken();
  const parentUri = deezerDef.parent[type] + name;
  const objectType = deezerDef.object[type];

  const displayTitle = type !== 'station' ? '' : title;

  return `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"
          xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">
          <item id="${id}" parentID="${parentUri}" restricted="true"><dc:title>${displayTitle}</dc:title><upnp:class>object.${objectType}</upnp:class>
          <desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">${token}</desc></item></DIDL-Lite>`;
}

function getURIandMetadata(type: string, resList: any): { uri: string; metadata: string } {
  const Id = type === 'album' ? resList.data[0].album.id : resList.data[0].artist.id;
  const Title = type === 'album' ? resList.data[0].album.title : resList.data[0].artist.name + ' Radio';
  const MetadataID = deezerDef.metastart[type] + encodeURIComponent(Id);

  return {
    metadata: getMetadata(type, MetadataID, Id, Title),
    uri: getURI(type, encodeURIComponent(Id)),
  };
}

function loadTracks(_type: string, tracksJson: any): { count: number; isArtist: boolean; queueTracks: MusicTrack[] } {
  const tracks = {
    count: 0,
    isArtist: false,
    queueTracks: [] as MusicTrack[],
  };

  if (tracksJson.data.length > 0) {
    tracks.queueTracks = tracksJson.data.reduce((tracksArray: MusicTrack[], track: any) => {
      let skip = false;

      for (let j = 0; j < tracksArray.length && !skip; j++) {
        skip = track.title === tracksArray[j].trackName;
      }

      if (!skip) {
        const metadataID = deezerDef.metastart.song + encodeURIComponent(track.id);
        const metadata = getMetadata('song', metadataID, track.title.toLowerCase(), track.title);
        const uri = getURI('song', encodeURIComponent(track.id));

        tracksArray.push({
          trackName: track.title,
          artistName: track.artist.name,
          uri,
          metadata,
        });
        tracks.count++;
      }
      return tracksArray;
    }, []);
  }

  return tracks;
}

function isEmpty(_type: string, resList: any): boolean {
  return resList.data.length === 0;
}

export default deezerDef;
