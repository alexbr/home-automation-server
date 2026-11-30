import { get } from 'http';
import { info, error } from './logger.js';

/** Optional parameters for amplifier commands. */
export interface AmpCommandOptions {
  /** Step increment for `volup` and `voldown` commands. */
  amount?: number | string;
}

/**
 * Sends an HTTP command to a LAN amplifier controller (e.g. `pwron`, `pwroff`, `volup`, `mute`).
 *
 * @param ampHost Hostname or IP address of the amplifier controller.
 * @param cmd Command path segment to invoke.
 * @param options Optional command arguments (such as volume step `amount`).
 * @returns Raw response body returned by the amplifier controller.
 */
export function sendCmd(ampHost: string, cmd: string, options?: AmpCommandOptions): Promise<string> {
  let url = `http://${ampHost}/${cmd}`;
  if ((cmd === 'volup' || cmd === 'voldown') && options && options.amount) {
    url = `${url}/${options.amount}`;
  }

  info(`sending ${cmd} to ${url}`);

  return new Promise((resolve, reject) => {
    get(url, (res) => {
      const { statusCode } = res;

      if (statusCode !== 200) {
        const msg = `request to ${url} failed`;
        error(msg);
        reject(msg);
        return;
      }

      let rawData = '';

      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        rawData += chunk;
      });
      res.on('end', () => {
        info(`received: ${rawData}`);
        resolve(rawData);
      });
    }).on('error', (e: Error) => {
      error(`Got error: ${e.message}`);
      reject(e);
    });
  });
}
