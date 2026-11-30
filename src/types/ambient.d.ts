declare module 'sonos-discovery' {
  export default class SonosSystem {
    zones: any[];
    constructor(settings?: any);
    getPlayer(roomName: string): any;
    getAnyPlayer(): any;
    applyPreset(preset: any): Promise<any>;
    [key: string]: any;
  }
}

declare module 'request' {
  const request: any;
  export default request;
}

declare module 'request-promise' {
  const requestPromise: any;
  export default requestPromise;
}

declare module 'anesidora' {
  const Anesidora: any;
  export default Anesidora;
}

declare module 'fuse.js' {
  export default class Fuse<T = any> {
    constructor(list: T[], options?: any);
    search(pattern: string): any[];
  }
}

declare module 'tplink-smarthome-api' {
  export class Client {
    constructor(options?: any);
    startDiscovery(options?: any): any;
  }
}

declare module 'music-metadata' {
  export function parseFile(filePath: string, options?: any): Promise<any>;
}

declare module 'json5' {
  const JSON5: {
    parse(text: string, reviver?: any): any;
    stringify(value: any, replacer?: any, space?: any): string;
  };
  export default JSON5;
}
