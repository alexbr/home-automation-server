import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function getSpotifyMetadata(uri: string, serviceType: string): string {
  return `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"
        xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">
        <item id="00030020${uri}" restricted="true"><upnp:class>object.item.audioItem.musicTrack</upnp:class>
        <desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">SA_RINCON${serviceType}_X_#Svc${serviceType}-0-Token</desc></item></DIDL-Lite>`;
}

function spotify(player: SonosPlayer, values: unknown[]): Promise<unknown> | undefined {
  const action = String(values[0]);
  const spotifyUri = String(values[1]);
  const encodedSpotifyUri = encodeURIComponent(spotifyUri);
  const sid = player.system.getServiceId('Spotify');

  let uri: string;
  if (spotifyUri.startsWith('spotify:track:')) {
    uri = `x-sonos-spotify:${encodedSpotifyUri}?sid=${sid}&flags=32&sn=1`;
  } else {
    uri = `x-rincon-cpcontainer:0006206c${encodedSpotifyUri}`;
  }

  const metadata = getSpotifyMetadata(encodedSpotifyUri, player.system.getServiceType('Spotify'));

  if (action === 'queue') {
    return player.coordinator.addURIToQueue(uri, metadata);
  }
  if (action === 'now') {
    const nextTrackNo = player.coordinator.state.trackNo + 1;
    let promise: Promise<unknown> = Promise.resolve();
    if (player.coordinator.avTransportUri.startsWith('x-rincon-queue') === false) {
      promise = promise.then(() => player.coordinator.setAVTransport(`x-rincon-queue:${player.coordinator.uuid}#0`));
    }

    return promise.then(() => {
      return player.coordinator
        .addURIToQueue(uri, metadata, true, nextTrackNo)
        .then((addToQueueStatus) => player.coordinator.trackSeek(addToQueueStatus.firsttracknumberenqueued))
        .then(() => player.coordinator.play());
    });
  }
  if (action === 'next') {
    const nextTrackNo = player.coordinator.state.trackNo + 1;
    return player.coordinator.addURIToQueue(uri, metadata, true, nextTrackNo);
  }
  return undefined;
}

/** Registers the `spotify` Sonos action to play, queue, or play-next a Spotify URI directly. */
export default function register(api: SonosApiLike): void {
  api.registerAction('spotify', spotify);
}
