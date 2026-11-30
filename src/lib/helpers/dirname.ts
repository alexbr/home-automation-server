import path from 'path';
import { fileURLToPath } from 'url';

/** Returns the directory path corresponding to an ESM `import.meta.url` string. */
export default function dirname(moduleUrl: string): string {
  const fileName = fileURLToPath(moduleUrl);
  return path.dirname(fileName);
}
