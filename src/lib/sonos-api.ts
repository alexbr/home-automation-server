import { registerAllActions } from './actions/index.js';
import type { Settings, SonosActionHandler, SonosActionOptions, SonosApiLike } from '../types/index.js';

/**
 * Central registry and dispatcher for modular Sonos control actions.
 * Registers all built-in actions synchronously upon instantiation.
 */
class SonosAPI implements SonosApiLike {
  settings: Settings;
  actions: Record<string, SonosActionHandler> = {};

  /** Creates a `SonosAPI` instance and registers all built-in actions. */
  constructor(settings: Settings) {
    this.settings = settings;
    this.loadActions();
  }

  /** Registers an action handler under the given lowercase action name. */
  registerAction(action: string, handler: SonosActionHandler): void {
    this.actions[action] = handler;
  }

  /** Dispatches a registered Sonos action against the target player. */
  handleAction(options: SonosActionOptions): Promise<unknown> {
    const player = options.player;

    if (!this.actions[options.action]) {
      return Promise.reject({ error: `action ' ${options.action}' not found` });
    }

    return Promise.resolve(this.actions[options.action](player, options.values));
  }

  /** Returns the configured HTTP or HTTPS port depending on `settings.https`. */
  getPort(): number | string {
    return this.settings.https ? this.settings.securePort : this.settings.port;
  }

  /** Returns the configured static webroot directory path. */
  getWebroot(): string {
    return this.settings.webroot;
  }

  /** Loads and registers all modular Sonos actions synchronously. */
  loadActions(): void {
    registerAllActions(this);
  }
}

export default SonosAPI;
