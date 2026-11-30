// Local stand-in for Vercel: serves public/ and runs the api/ functions.
// Run with LOCAL_DATA_FILE set so data is kept in a file instead of Vercel Blob.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 3000);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.txt': 'text/plain' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  try {
    if (url.pathname === '/__test/jwks' && process.env.TEST_JWKS_FILE) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(await readFile(process.env.TEST_JWKS_FILE));
    }
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5).replace(/[^a-z-]/g, '');
      const mod = await import(pathToFileURL(path.join(root, 'api', `${name}.js`)).href).catch(() => null);
      const handler = mod?.[req.method];
      if (!handler) { res.writeHead(mod ? 405 : 404); return res.end(); }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => k !== 'connection'));
      const request = new Request(url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
      const response = await handler(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      return res.end(Buffer.from(await response.arrayBuffer()));
    }
    const file = url.pathname === '/' ? '/index.html' : path.posix.normalize(url.pathname);
    const body = await readFile(path.join(root, 'public', file));
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch (err) {
    if (err.code === 'ENOENT') { res.writeHead(404); return res.end('Not found'); }
    console.error(err);
    res.writeHead(500); res.end('Server error');
  }
}).listen(port, () => console.log(`Status page running at http://localhost:${port}`));
