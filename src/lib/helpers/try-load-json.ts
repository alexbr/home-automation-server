import { readFileSync } from 'fs';
import json5 from 'json5';
import loggerJs from '../logger.js';

/**
 * Attempts to read and parse a JSON5 file from disk, returning an empty object on missing or invalid files.
 */
function tryLoadJson(filePath: string): Record<string, unknown> {
  try {
    const fileContent = readFileSync(filePath, 'utf8');
    const parsedContent = json5.parse(fileContent);
    if (parsedContent && typeof parsedContent === 'object') {
      return parsedContent as Record<string, unknown>;
    }
  } catch (e: unknown) {
    const err = e as NodeJS.ErrnoException;
    if (err && err.code === 'ENOENT') {
      loggerJs.info(`Could not find file ${filePath}`);
    } else {
      loggerJs.warn(`Could not read file ${filePath}, ignoring.`, e);
    }
  }
  return {};
}

export default tryLoadJson;
