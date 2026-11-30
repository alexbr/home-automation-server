import { parseFile } from 'music-metadata';

async function fileDuration(filePath: string): Promise<number> {
  const info = await parseFile(filePath, { duration: true });
  return Math.ceil((info.format.duration || 0) * 1000);
}

export default fileDuration;
