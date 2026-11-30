import type { SonosApiLike } from '../../types/index.js';
import amazonMusic from './amazonMusic.js';
import appleMusic from './appleMusic.js';
import clearqueue from './clearqueue.js';
import equalizer from './equalizer.js';
import favorite from './favorite.js';
import favorites from './favorites.js';
import group from './group.js';
import linein from './linein.js';
import lockvolumes from './lockvolumes.js';
import musicSearch from './musicSearch.js';
import mute from './mute.js';
import nextprevious from './nextprevious.js';
import pauseall from './pauseall.js';
import playlist from './playlist.js';
import playlists from './playlists.js';
import playmode from './playmode.js';
import playpause from './playpause.js';
import playTrack from './playTrack.js';
import preset from './preset.js';
import queue from './queue.js';
import reindex from './reindex.js';
import search from './search.js';
import seek from './seek.js';
import services from './services.js';
import sleep from './sleep.js';
import spotify from './spotify.js';
import state from './state.js';
import sub from './sub.js';
import tunein from './tunein.js';
import volume from './volume.js';
import zones from './zones.js';

const actionRegistrars: Array<(api: SonosApiLike) => void> = [
  amazonMusic,
  appleMusic,
  clearqueue,
  equalizer,
  favorite,
  favorites,
  group,
  linein,
  lockvolumes,
  musicSearch,
  mute,
  nextprevious,
  pauseall,
  playlist,
  playlists,
  playmode,
  playpause,
  playTrack,
  preset,
  queue,
  reindex,
  search,
  seek,
  services,
  sleep,
  spotify,
  state,
  sub,
  tunein,
  volume,
  zones,
];

/**
 * Registers all built-in Sonos API action handlers onto the given API instance.
 *
 * @param api - Sonos API dispatcher implementing `registerAction`.
 */
export function registerAllActions(api: SonosApiLike): void {
  for (const register of actionRegistrars) {
    register(api);
  }
}
