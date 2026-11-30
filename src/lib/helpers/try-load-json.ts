import { readFileSync } from 'fs';
import json5 from 'json5';
import loggerJs from '../logger.js';

function tryLoadJson(filePath: string): Record<string, any> {
  try {
    const fileContent = readFileSync(filePath, 'utf8');
    const parsedContent = json5.parse(fileContent);
    return parsedContent;
  } catch (e: any) {
    if (e && e.code === 'ENOENT') {
      loggerJs.info(`Could not find file ${filePath}`);
    } else {
      loggerJs.warn(`Could not read file ${filePath}, ignoring.`, e);
    }
  }
  return {};
}

export default tryLoadJson;
