// The status history lives in one private Vercel Blob file. For local testing,
// set LOCAL_DATA_FILE to keep it in a file instead.
import { readFile, writeFile } from 'node:fs/promises';

const PATHNAME = 'status/data.json';
const localFile = () => process.env.LOCAL_DATA_FILE;

export async function load() {
  if (localFile()) {
    try {
      return JSON.parse(await readFile(localFile(), 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }
  const { get } = await import('@vercel/blob');
  // useCache: false reads the latest copy from storage, not a CDN copy that may be a minute old.
  const result = await get(PATHNAME, { access: 'private', useCache: false });
  if (!result?.stream) return null;
  return JSON.parse(await new Response(result.stream).text());
}

export async function save(data) {
  const body = JSON.stringify(data);
  if (localFile()) return writeFile(localFile(), body);
  const { put } = await import('@vercel/blob');
  await put(PATHNAME, body, {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });
}
