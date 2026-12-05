/** Credentials for HTTP Basic Authentication on web routes. */
export interface AuthSettings {
  username: string;
  password: string;
}

/** TLS configuration for enabling the optional HTTPS server. */
export interface HttpsSettings {
  /** Path to a PKCS#12 (`.pfx`) certificate bundle. */
  pfx?: string;
  /** Passphrase for the PKCS#12 bundle, if encrypted. */
  passphrase?: string;
  /** Path to a PEM-encoded private key (used with `cert`). */
  key?: string;
  /** Path to a PEM-encoded certificate (used with `key`). */
  cert?: string;
}

/** Spotify Web API credentials and Sonos account metadata. */
export interface SpotifySettings {
  /** Fallback Sonos account serial number when `/status/accounts` lookup fails. */
  accountSN?: number | string;
  /** Spotify Developer application client ID. */
  clientId?: string;
  /** Spotify Developer application client secret. */
  clientSecret?: string;
}

/** Fallback Sonos account metadata for a music service. */
export interface MusicServiceAccountSettings {
  /** Fallback Sonos account serial number. */
  accountSN?: number | string;
}

/** Settings for local Sonos music library search. */
export interface LibrarySettings {
  /** Maximum number of shuffled tracks returned for a library song search (default: `50`). */
  randomQueueLimit?: number;
}

/** MySQL connection parameters used by `RoomServiceHelper`. */
export interface MysqlSettings {
  socket?: string;
  host?: string;
  user?: string;
  password?: string;
  database?: string;
}

/** A quick link entry displayed on the dashboard. */
export interface DashboardLink {
  /** Human-readable link title. */
  label: string;
  /** Target URL (relative or absolute). */
  url: string;
  /** Whether to open the link in a new browser tab. */
  external?: boolean;
}

/** Default visibility and sizing preferences for a dashboard widget. */
export interface DashboardWidgetPref {
  /** Registered widget identifier (e.g. `'sonos-player'`, `'hs100'`). */
  id: string;
  /** Whether the widget is enabled by default. */
  enabled?: boolean;
  /** Whether the widget spans wide columns on larger screens. */
  wide?: boolean;
}

/** Server-provided defaults for the customizable touch dashboard. */
export interface DashboardSettings {
  /** Custom dashboard header title. */
  title?: string;
  /** Ordered list of default widget visibility/sizing overrides. */
  widgets?: DashboardWidgetPref[];
  /** Quick links shown in the Links widget. */
  links?: DashboardLink[];
  /** Ordered list of Sonos favorite titles to pin at the top of the Favorites grid. */
  pinnedFavorites?: string[];
}

/** Connection and entity filter settings for the Home Assistant REST API proxy. */
export interface HomeAssistantSettings {
  /** Full base URL (e.g. `http://192.168.10.28:8123`). Takes precedence over `host`/`port`. */
  url?: string;
  /** Hostname or IP address (e.g. `homeassistant.rodriguez.lan`). */
  host?: string;
  /** Port number used with `host` (default: `8123`). */
  port?: number | string;
  /** Protocol used with `host` (default: `'http'`). */
  protocol?: 'http' | 'https';
  /** Long-Lived Access Token created in Home Assistant user profile. */
  token?: string;
  /** Optional explicit allowlist of entity IDs to expose in the dashboard. */
  entities?: string[];
  /** Optional domain filter when `entities` is omitted. */
  domains?: string[];
}

/** Mapping between a Sonos room name and a LAN-controlled amplifier host. */
export interface AmpControlSetting {
  /** Hostname or IP address of the amplifier HTTP controller. */
  host: string;
  /** Sonos room name associated with this amplifier (matched case-insensitively). */
  room: string;
}

/** Top-level runtime configuration merged from defaults and `settings.json`. */
export interface Settings {
  /** HTTP listen port (default: `5005`). */
  port: number | string;
  /** HTTPS listen port when `https` is configured (default: `5006`). */
  securePort: number | string;
  /** Directory for cached data such as `library.json`. */
  cacheDir: string;
  /** Directory serving static assets (`static/`). */
  webroot: string;
  /** Directory containing JSON5 Sonos preset files (`presets/`). */
  presetDir: string;
  /** Default volume level used for announcements. */
  announceVolume: number;
  /** Optional URL prefix when hosted behind a reverse proxy subpath. */
  urlPrefix?: string;
  /** Alexa Skill ID enforced on incoming `/sonos-alexa` requests when set. */
  appId?: string;
  /** Enable `Signature-256` request signature verification on `/sonos-alexa` (default: `true`). */
  alexaVerifySignature?: boolean;
  /** Enable 150s request timestamp verification on `/sonos-alexa` (default: `true`). */
  alexaVerifyTimestamp?: boolean;
  /** Optional HTTP Basic Auth settings for non-Alexa routes. */
  auth?: AuthSettings;
  /** Optional HTTPS server certificate settings. */
  https?: HttpsSettings;
  /** Default Sonos room name when an Echo device has no saved room. */
  defaultRoom?: string;
  /** Allowed Sonos room names (canonical casing used for Sonos player lookups). */
  validRooms?: string[];
  /** Allowed music service identifiers (e.g. `spotify`, `apple`, `library`). */
  validServices?: string[];
  /** Automatically persist room/service changes to MySQL when overridden in a voice command. */
  autoSaveRoomAndService?: boolean;
  /** @deprecated Prefer `autoSaveRoomAndService`. */
  autoSaveRoom?: boolean;
  /** Default music service when none is saved for an Echo device (default: `'presets'`). */
  defaultMusicService?: string;
  spotify?: SpotifySettings;
  apple?: MusicServiceAccountSettings;
  deezer?: MusicServiceAccountSettings;
  elite?: MusicServiceAccountSettings;
  library?: LibrarySettings;
  db?: { mysql?: MysqlSettings };
  ampControl?: AmpControlSetting[];
  /** Optional Home Assistant connection and entity filter settings. */
  homeAssistant?: HomeAssistantSettings;
  /** Optional defaults for the web dashboard layout and links. */
  dashboard?: DashboardSettings;
}

/** Playback mode flags reported by a Sonos coordinator. */
export interface SonosPlayMode {
  repeat: string | boolean;
  shuffle: boolean;
  crossfade: boolean;
}

/** Metadata for the track currently loaded on a Sonos player. */
export interface SonosCurrentTrack {
  title: string;
  artist: string;
  album?: string;
  uri?: string;
  albumArtUri?: string;
  absoluteAlbumArtUri?: string;
}

/** Current transport and audio state of a Sonos player. */
export interface SonosPlayerState {
  volume: number;
  mute: boolean;
  playbackState: string;
  trackNo: number;
  elapsedTime?: number;
  playMode: SonosPlayMode;
  currentTrack: SonosCurrentTrack;
}

/** A single item in a Sonos playback queue. */
export interface SonosQueueItem {
  title: string;
  artist: string;
  album: string;
  albumArtUri?: string;
}

/** Response returned by Sonos after enqueuing a URI. */
export interface SonosAddToQueueStatus {
  firsttracknumberenqueued: number;
}

/** A Sonos favorite or saved playlist entry. */
export interface SonosFavoriteOrPlaylist {
  title: string;
  uri?: string;
  metadata?: string;
  albumArtUri?: string;
}

/** A single item returned by `player.browse()` for the local music library. */
export interface SonosBrowseItem {
  uri?: string;
  title: string;
  artist?: string;
  album?: string;
  albumTrackNumber: number;
}

/** Paginated result returned by `player.browse()`. */
export interface SonosBrowseResult {
  items: SonosBrowseItem[];
  startIndex: number;
  numberReturned: number;
  totalMatches: number;
}

/** Preset definition passed to `SonosDiscovery.applyPreset()`. */
export interface SonosPreset {
  players?: Array<{ roomName: string; volume?: number }>;
  playMode?: Partial<SonosPlayMode>;
  uri?: string;
  metadata?: string;
  state?: string;
  pauseOthers?: boolean;
}

/** Coordinator interface controlling playback and queue state for a Sonos zone group. */
export interface SonosCoordinator {
  uuid: string;
  roomName: string;
  state: SonosPlayerState;
  avTransportUri: string;
  avTransportUriMetadata?: string;
  play(): Promise<unknown>;
  pause(): Promise<unknown>;
  nextTrack(): Promise<unknown>;
  previousTrack(): Promise<unknown>;
  clearQueue(): Promise<unknown>;
  getQueue(limit?: number, offset?: number): Promise<SonosQueueItem[]>;
  addURIToQueue(
    uri: string,
    metadata: string,
    enqueueAsNext?: boolean,
    desiredFirstTrackNumberEnqueued?: number
  ): Promise<SonosAddToQueueStatus>;
  setAVTransport(uri: string, metadata?: string): Promise<unknown>;
  trackSeek(trackNo: number): Promise<unknown>;
  timeSeek(time: string | number): Promise<unknown>;
  sleep(timestamp: string | number): Promise<unknown>;
  repeat(mode: string): Promise<unknown>;
  shuffle(enabled: boolean): Promise<unknown>;
  crossfade(enabled: boolean): Promise<unknown>;
  setGroupVolume(volume: string | number): Promise<unknown>;
  muteGroup(): Promise<unknown>;
  unMuteGroup(): Promise<unknown>;
  replaceWithFavorite(title: string): Promise<unknown>;
  replaceWithPlaylist(title: string): Promise<unknown>;
}

/** Individual Sonos speaker/player discovered on the local network. */
export interface SonosPlayer {
  uuid: string;
  roomName: string;
  baseUrl: string;
  state: SonosPlayerState;
  currentPlayMode?: SonosPlayMode;
  groupState?: unknown;
  hasSub?: boolean;
  coordinator: SonosCoordinator;
  system: SonosDiscovery;
  play(): Promise<unknown>;
  pause(): Promise<unknown>;
  mute(): Promise<unknown>;
  unMute(): Promise<unknown>;
  setVolume(volume: string | number): Promise<unknown>;
  setBass(level: number): Promise<unknown>;
  setTreble(level: number): Promise<unknown>;
  nightMode(enable: boolean): Promise<unknown>;
  speechEnhancement(enable: boolean): Promise<unknown>;
  setAVTransport(uri: string, metadata?: string): Promise<unknown>;
  becomeCoordinatorOfStandaloneGroup(): Promise<unknown>;
  subEnable(): Promise<unknown>;
  subDisable(): Promise<unknown>;
  subGain(value: string | number): Promise<unknown>;
  subCrossover(value: string | number): Promise<unknown>;
  subPolarity(value: string | number): Promise<unknown>;
  browse(objectId: string, startIndex: number, requestedCount: number): Promise<SonosBrowseResult>;
}

/** A Sonos zone group containing its coordinator and all member players. */
export interface SonosZone {
  uuid: string;
  coordinator: SonosPlayer;
  members: SonosPlayer[];
}

/** Payload emitted by `SonosDiscovery` on `volume-change` events. */
export interface SonosVolumeChangeEvent {
  uuid: string;
}

/** Sonos network discovery system interface (`sonos-discovery`). */
export interface SonosDiscovery {
  zones: SonosZone[];
  players: SonosPlayer[];
  availableServices?: unknown;
  getPlayer(roomName: string): SonosPlayer | undefined;
  getAnyPlayer(): SonosPlayer;
  getPlayerByUUID(uuid: string): SonosPlayer;
  getServiceId(serviceName: string): string;
  getServiceType(serviceName: string): string;
  getFavorites(): Promise<SonosFavoriteOrPlaylist[]>;
  getPlaylists(): Promise<SonosFavoriteOrPlaylist[]>;
  applyPreset(preset: SonosPreset): Promise<unknown>;
  refreshShareIndex(): Promise<unknown>;
  on(event: 'volume-change', listener: (this: SonosDiscovery, info: SonosVolumeChangeEvent) => void): void;
  removeListener(event: 'volume-change', listener: (this: SonosDiscovery, info: SonosVolumeChangeEvent) => void): void;
}

/** TP-Link HS100 smart plug device interface (`tplink-smarthome-api`). */
export interface TplinkPlug {
  name: string;
  host: string;
  getInfo(options?: { timeout?: number }): Promise<unknown>;
  getPowerState(options?: { timeout?: number }): Promise<boolean>;
  setPowerState(enabled: boolean): Promise<boolean>;
}

/** Arguments passed to `SonosApiLike.handleAction()`. */
export interface SonosActionOptions {
  /** Lowercased registered action name (e.g. `'play'`, `'volume'`, `'search'`). */
  action: string;
  /** Positional action arguments. */
  values: unknown[];
  /** Target Sonos player resolved for the request. */
  player: SonosPlayer;
}

/** Handler function registered for a Sonos API action. */
export type SonosActionHandler = (player: SonosPlayer, values: unknown[]) => unknown;

/** Registry and dispatcher for modular Sonos actions. */
export interface SonosApiLike {
  settings: Settings;
  registerAction(action: string, handler: SonosActionHandler): void;
  handleAction(options: SonosActionOptions): Promise<unknown>;
  getPort(): number | string;
  getWebroot(): string;
}

/** Normalized playable track returned by a music service search. */
export interface MusicTrack {
  trackName: string;
  artistName: string;
  albumName?: string;
  albumTrackNumber?: number;
  uri: string;
  metadata: string;
}

/** Normalized track list returned by `MusicServiceDef.tracks()`. */
export interface MusicTracksResult {
  count: number;
  isArtist: boolean;
  queueTracks: MusicTrack[];
}

/** Sonos AVTransport/queue URI paired with its DIDL-Lite XML metadata. */
export interface UriAndMetadata {
  uri: string;
  metadata: string;
}

/** Adapter contract implemented by each supported music service (Spotify, Apple, Deezer, Library). */
export interface MusicServiceDef {
  /** Query-string parameter prefix for country/market filtering (or empty string if unsupported). */
  country: string;
  /** Base search endpoint URLs keyed by search type (`album`, `song`, `station`, `playlist`). */
  search: Record<string, string>;
  /** Sonos DIDL metadata ID prefixes keyed by media type. */
  metastart: Record<string, string>;
  /** Sonos DIDL parent URI prefixes keyed by media type. */
  parent: Record<string, string>;
  /** UPnP object class suffixes keyed by media type. */
  object: Record<string, string>;
  /** Binds Sonos service IDs, account serial number, and country before generating URIs/metadata. */
  service: (player: SonosPlayer, accountId: string, accountSN: string | number, country: string) => void;
  /** Formats structured `artist`/`album`/`track` fields into a service-specific query string. */
  term: (type: string, term: string, artist: string, album: string, track: string) => string;
  /** Converts a raw search response into a normalized `MusicTracksResult`. */
  tracks: (type: string, tracksJson: unknown) => MusicTracksResult;
  /** Returns `true` when the raw search response contains no matching results. */
  empty: (type: string, resList: unknown) => boolean;
  /** Builds a Sonos DIDL-Lite XML metadata payload for a media item. */
  metadata: (type: string, id: string, name: string, title: string, parentUri?: string) => string;
  /** Extracts the primary playable URI and DIDL-Lite metadata for albums, stations, or playlists. */
  urimeta: (type: string, resList: unknown) => UriAndMetadata;
  /** Returns HTTP authorization headers for the service, or `null` if unauthenticated. */
  headers: () => Record<string, string> | null;
  /** Ensures valid authentication credentials/tokens are loaded prior to an API request. */
  authenticate: () => Promise<void>;
  /** Optional hook to invalidate cached auth tokens (e.g. before retrying after HTTP 401). */
  clearToken?: () => void;
}
