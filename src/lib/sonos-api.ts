import { registerAllActions } from './actions/index.js';
import type { Settings, SonosActionHandler, SonosActionOptions, SonosApiLike } from '../types/index.js';

class SonosAPI implements SonosApiLike {
  settings: Settings;
  actions: Record<string, SonosActionHandler> = {};

  constructor(settings: Settings) {
    this.settings = settings;
    this.loadActions();
  }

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
    registerAllActions(this);
  }
}

export default SonosAPI;
