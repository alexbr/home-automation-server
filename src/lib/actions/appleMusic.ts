import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function getMetadata(id: string, parentUri: string, type: string, title: string): string {
  return `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"
  xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">
  <item id="${id}" parentID="${parentUri}" restricted="true"><dc:title>"${title}"</dc:title><upnp:class>object.item.audioItem.${type}</upnp:class>
  <desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">SA_RINCON52231_X_#Svc52231-0-Token</desc></item></DIDL-Lite>`;
}

function getSongUri(id: string): string {
  return `x-sonos-http:${id}.mp4?sid=204&flags=8224&sn=4`;
}

function getAlbumUri(id: string): string {
  return `x-rincon-cpcontainer:0004206c${id}`;
}

const uriTemplates: Record<string, (id: string) => string> = {
  song: getSongUri,
  album: getAlbumUri,
};

const CLASSES: Record<string, string> = {
  song: 'musicTrack',
  album: 'musicAlbum',
};

const METADATA_URI_STARTERS: Record<string, string> = {
  song: '00032020',
  album: '0004206c',
};

const PARENTS: Record<string, string> = {
  song: '0004206calbum%3a',
  album: '00020000album%3a',
};

function appleMusic(player: SonosPlayer, values: unknown[]): Promise<unknown> | undefined {
  const action = String(values[0]);
  const trackID = String(values[1]);
  const type = trackID.split(':')[0];

  const metadataID = METADATA_URI_STARTERS[type] + encodeURIComponent(trackID);
  const metadata = getMetadata(metadataID, PARENTS[type], CLASSES[type], '');
  const uri = uriTemplates[type](encodeURIComponent(trackID));

  if (action === 'queue') {
    return player.coordinator.addURIToQueue(uri, metadata);
  }
  if (action === 'now') {
    const nextTrackNo = player.coordinator.state.trackNo + 1;
    return player.coordinator
      .addURIToQueue(uri, metadata, true, nextTrackNo)
      .then(() => player.coordinator.nextTrack())
      .then(() => player.coordinator.play());
  }
  if (action === 'next') {
    const nextTrackNo = player.coordinator.state.trackNo + 1;
    return player.coordinator.addURIToQueue(uri, metadata, true, nextTrackNo);
  }
  return undefined;
}

/** Registers the `applemusic` Sonos action for queuing or playing Apple Music items. */
export default function register(api: SonosApiLike): void {
  api.registerAction('applemusic', appleMusic);
}
