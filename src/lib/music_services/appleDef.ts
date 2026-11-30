import type { MusicServiceDef, MusicTrack } from '../../types/index.js';

let sid = '';
let serviceType = '';
let accountId = '';
let accountSN: string | number = '';
let country = '';

const appleDef: MusicServiceDef = {
  country: '&country=',
  search: {
    album: 'https://itunes.apple.com/search?media=music&limit=1&entity=album&attribute=albumTerm&term=',
    song: 'https://itunes.apple.com/search?media=music&limit=50&entity=song&term=',
    station: 'https://itunes.apple.com/search?media=music&limit=50&entity=musicArtist&term=',
  },
  metastart: {
    album: '0004206calbum%3a',
    song: '00032020song%3a',
    station: '000c206cradio%3ara.',
  },
  parent: {
    album: '00020000album:',
    song: '00020000song:',
    station: '00020000radio:',
  },
  object: {
    album: 'container.album.musicAlbum.#AlbumView',
    song: 'item.audioItem.musicTrack.#SongTitleWithArtistAndAlbum',
    station: 'item.audioItem.audioBroadcast',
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
    return `x-rincon-cpcontainer:0004206calbum%3a${id}`;
  }
  if (type === 'song') {
    return `x-sonos-http:song%3a${id}.mp4?sid=${sid}&flags=8224&sn=${accountSN}`;
  }
  if (type === 'station') {
    return `x-sonosapi-radio:radio%3ara.${id}?sid=${sid}&flags=8300&sn=${accountSN}`;
  }
  return '';
}

function getServiceToken(): string {
  return `SA_RINCON${serviceType}_X_#Svc${serviceType}-0-Token`;
}

function setService(player: any, p_accountId: string, p_accountSN: string | number, p_country: string): void {
  sid = player.system.getServiceId('Apple Music');
  serviceType = player.system.getServiceType('Apple Music');
  accountId = p_accountId;
  accountSN = p_accountSN;
  country = p_country;
  void accountId;
  void country;
}

function getSearchTerm(type: string, _term: string, artist: string, album: string, track: string): string {
  let newTerm = artist;

  if (newTerm !== '' && (artist !== '' || track !== '')) {
    newTerm += ' ';
  }
  newTerm += type === 'album' ? album : track;
  newTerm = encodeURIComponent(newTerm);
  if (artist !== '') {
    newTerm += '&attribute=artistTerm';
  }
  if (track !== '') {
    newTerm += '&attribute=songTerm';
  }

  return newTerm;
}

function getMetadata(type: string, id: string, name: string, title: string): string {
  const token = getServiceToken();
  const parentUri = appleDef.parent[type] + name;
  const objectType = appleDef.object[type];

  const displayTitle = type === 'station' ? title + ' Radio' : '';

  return `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"
          xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">
          <item id="${id}" parentID="${parentUri}" restricted="true"><dc:title>${displayTitle}</dc:title><upnp:class>object.${objectType}</upnp:class>
          <desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">${token}</desc></item></DIDL-Lite>`;
}

function getURIandMetadata(type: string, resList: any): { uri: string; metadata: string } {
  let Id = '';
  let Title = '';

  if (type === 'album') {
    Id = resList.results[0].collectionId;
    Title = resList.results[0].collectionName;
  } else if (type === 'station') {
    Id = resList.results[0].artistId;
    Title = resList.results[0].artistName;
  } else {
    Id = resList.results[0].id;
    Title = resList.results[0].name;
  }
  const Name = Title.toLowerCase().replace(' radio', '').replace('radio ', '').replace("'", '&apos;');
  const MetadataID = appleDef.metastart[type] + encodeURIComponent(Id);

  return {
    metadata: getMetadata(type, MetadataID, Name, Title),
    uri: getURI(type, encodeURIComponent(Id)),
  };
}

function loadTracks(_type: string, tracksJson: any): { count: number; isArtist: boolean; queueTracks: MusicTrack[] } {
  const tracks = {
    count: 0,
    isArtist: false,
    queueTracks: [] as MusicTrack[],
  };

  if (tracksJson.resultCount > 0) {
    tracks.queueTracks = tracksJson.results.reduce((tracksArray: MusicTrack[], track: any) => {
      if (track.isStreamable) {
        let skip = false;

        for (let j = 0; j < tracksArray.length && !skip; j++) {
          skip = track.trackName === tracksArray[j].trackName;
        }

        if (!skip) {
          const metadataID = appleDef.metastart.song + encodeURIComponent(track.trackId);
          const metadata = getMetadata('song', metadataID, track.trackId, track.trackName);
          const uri = getURI('song', encodeURIComponent(track.trackId));

          tracksArray.push({
            trackName: track.trackName,
            artistName: track.artistName,
            uri,
            metadata,
          });
          tracks.count++;
        }
      }
      return tracksArray;
    }, []);
  }

  return tracks;
}

function isEmpty(_type: string, resList: any): boolean {
  return resList.resultCount === 0;
}

export default appleDef;
