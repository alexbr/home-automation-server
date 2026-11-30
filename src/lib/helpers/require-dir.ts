import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import logger from '../logger.js';

export default function requireDir(cwd: string, cb: (mod: any) => void): void {
  const files = readdirSync(cwd);

  files
    .map((name) => {
      const fullPath = join(cwd, name);
      return {
        name,
        fullPath,
        stat: statSync(fullPath),
      };
    })
    .filter((file) => {
      return !file.stat.isDirectory()
        && !file.name.startsWith('.')
        && file.name.endsWith('.js');
    })
    .forEach(async (file) => {
      logger.info(`loading ${file.fullPath}`);
      const { default: result } = await import(pathToFileURL(file.fullPath).href);
      cb(result);
    });
}
