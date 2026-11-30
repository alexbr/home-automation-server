import type { SonosApiLike, SonosPlayer, SonosQueueItem } from '../../types/index.js';

function simplify(items: SonosQueueItem[]): SonosQueueItem[] {
  return items.map((item) => ({
    title: item.title,
    artist: item.artist,
    album: item.album,
    albumArtUri: item.albumArtUri,
  }));
}

function queue(player: SonosPlayer, values: unknown[]): Promise<SonosQueueItem[]> {
  const detailed = values[values.length - 1] === 'detailed';
  let limit: number | undefined;
  let offset: number | undefined;

  if (/\d+/.test(String(values[0] ?? ''))) {
    limit = parseInt(String(values[0]), 10);
  }

  if (/\d+/.test(String(values[1] ?? ''))) {
    offset = parseInt(String(values[1]), 10);
  }

  const promise = player.coordinator.getQueue(limit, offset);

  if (detailed) {
    return promise;
  }

  return promise.then(simplify);
}

/** Registers the `queue` Sonos action to retrieve items in a player's current queue. */
export default function register(api: SonosApiLike): void {
  api.registerAction('queue', queue);
}
