export interface AuthSettings {
  username: string;
  password: string;
}

export interface HttpsSettings {
  pfx?: string;
  passphrase?: string;
  key?: string;
  cert?: string;
}

export interface SpotifySettings {
  accountSN?: number | string;
  clientId?: string;
  clientSecret?: string;
}

export interface MysqlSettings {
  socket?: string;
  host?: string;
  user?: string;
  password?: string;
  database?: string;
}

export interface AmpControlSetting {
  host: string;
  room: string;
}

export interface Settings {
  port: number | string;
  securePort: number | string;
  cacheDir: string;
  webroot: string;
  presetDir: string;
  announceVolume: number;
  urlPrefix?: string;
  appId?: string;
  alexaVerifySignature?: boolean;
  alexaVerifyTimestamp?: boolean;
  auth?: AuthSettings;
  https?: HttpsSettings;
  defaultRoom?: string;
  validRooms?: string[];
  validServices?: string[];
  autoSaveRoomAndService?: boolean;
  autoSaveRoom?: boolean;
  defaultMusicService?: string;
  spotify?: SpotifySettings;
  apple?: { accountSN?: number | string };
  deezer?: { accountSN?: number | string };
  elite?: { accountSN?: number | string };
  db?: { mysql?: MysqlSettings };
  ampControl?: AmpControlSetting[];
  [key: string]: any;
}

export interface SonosDiscovery {
  zones: any[];
  getPlayer(roomName: string): any;
  getAnyPlayer(): any;
  applyPreset?(preset: any): Promise<any>;
  [key: string]: any;
}

export interface SonosActionOptions {
  action: string;
  values: any[];
  player: any;
}

export type SonosActionHandler = (player: any, values: any[]) => any;

export interface SonosApiLike {
  settings: Settings;
  registerAction(action: string, handler: SonosActionHandler): void;
  handleAction(options: SonosActionOptions): Promise<any>;
  getPort(): number | string;
  getWebroot(): string;
}

export interface MusicTrack {
  trackName: string;
  artistName: string;
  albumName?: string;
  uri: string;
  metadata: string;
}

export interface MusicServiceDef {
  country: string;
  search: Record<string, string>;
  metastart: Record<string, string>;
  parent: Record<string, string>;
  object: Record<string, string>;
  service: (player: any, accountId: string, accountSN: string | number, country: string) => void;
  term: (type: string, term: string, artist: string, album: string, track: string) => string;
  tracks: (type: string, tracksJson: any) => { count: number; isArtist: boolean; queueTracks: MusicTrack[] };
  empty: (type: string, resList: any) => boolean;
  metadata: (type: string, id: string, name: string, title: string, parentUri?: string) => string;
  urimeta: (type: string, resList: any) => { uri: string; metadata: string };
  headers: () => Record<string, string> | null;
  authenticate: () => Promise<void>;
  clearToken?: () => void;
  [key: string]: any;
}
