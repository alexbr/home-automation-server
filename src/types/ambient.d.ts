declare module 'sonos-discovery' {
  import type { Settings, SonosDiscovery } from '../types/index.js';
  export default class SonosSystem implements SonosDiscovery {
    zones: SonosDiscovery['zones'];
    players: SonosDiscovery['players'];
    availableServices?: unknown;
    constructor(settings?: Partial<Settings>);
    getPlayer: SonosDiscovery['getPlayer'];
    getAnyPlayer: SonosDiscovery['getAnyPlayer'];
    getPlayerByUUID: SonosDiscovery['getPlayerByUUID'];
    getServiceId: SonosDiscovery['getServiceId'];
    getServiceType: SonosDiscovery['getServiceType'];
    getFavorites: SonosDiscovery['getFavorites'];
    getPlaylists: SonosDiscovery['getPlaylists'];
    applyPreset: SonosDiscovery['applyPreset'];
    refreshShareIndex: SonosDiscovery['refreshShareIndex'];
    on: SonosDiscovery['on'];
    removeListener: SonosDiscovery['removeListener'];
  }
}

declare module 'fuse.js' {
  export interface FuseOptions<T> {
    keys?: Array<keyof T | string>;
    threshold?: number;
    distance?: number;
    maxPatternLength?: number;
  }

  export default class Fuse<T = unknown> {
    constructor(list: T[], options?: FuseOptions<T>);
    search(pattern: string): T[];
  }
}

declare module 'tplink-smarthome-api' {
  import type { TplinkPlug } from '../types/index.js';

  export interface DiscoveryEmitter {
    on(event: 'plug-new' | 'plug-offline', listener: (plug: TplinkPlug) => void): DiscoveryEmitter;
  }

  export class Client {
    constructor(options?: { debug?: boolean });
    startDiscovery(options?: Record<string, unknown>): DiscoveryEmitter;
  }
}

declare module 'json5' {
  const JSON5: {
    parse(text: string): unknown;
    stringify(value: unknown): string;
  };
  export default JSON5;
}
