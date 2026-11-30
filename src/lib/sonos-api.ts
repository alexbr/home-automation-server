import path from 'path';
import requireDir from './helpers/require-dir.js';
import dirname from './helpers/dirname.js';
import type { Settings, SonosActionHandler, SonosActionOptions, SonosApiLike } from '../types/index.js';

const dirName = dirname(import.meta.url);

class SonosAPI implements SonosApiLike {
  settings: Settings;
  actions: Record<string, SonosActionHandler> = {};

  constructor(settings: Settings) {
    this.settings = settings;
    this.loadActions();
  }

  // this handles registering of all actions
  registerAction(action: string, handler: SonosActionHandler): void {
    this.actions[action] = handler;
  }

  handleAction(options: SonosActionOptions): Promise<any> {
    const player = options.player;

    if (!this.actions[options.action]) {
      return Promise.reject({ error: `action ' ${options.action}' not found` });
    }

    return Promise.resolve(this.actions[options.action](player, options.values));
  }

  getPort(): number | string {
    return this.settings.https ? this.settings.securePort : this.settings.port;
  }

  getWebroot(): string {
    return this.settings.webroot;
  }

  loadActions(): void {
    // load modularized actions from dist/lib/actions
    requireDir(path.join(dirName, 'actions'), (registerAction: (api: SonosApiLike) => void) => {
      registerAction(this);
    });
  }
}

export default SonosAPI;
