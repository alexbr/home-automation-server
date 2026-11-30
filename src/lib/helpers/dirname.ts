import path from 'path';
import { fileURLToPath } from 'url';

export default function dirname(moduleUrl: string): string {
  const fileName = fileURLToPath(moduleUrl);
  return path.dirname(fileName);
}
