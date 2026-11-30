// Local preview: node scripts/preview.mjs demo|real
// demo: made-up data from seed-demo.mjs (port 3001). real: data sent by a local run of check.mjs (port 3002).
// The local test password comes from DASHBOARD_PASSWORD in .env.local (not committed, not deployed).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] === 'real' ? 'real' : 'demo';
const port = mode === 'real' ? 3002 : 3001;
try {
  for (const line of readFileSync(path.join(root, '.env.local'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m) process.env[m[1]] ??= m[2];
  }
} catch {}
Object.assign(process.env, {
  PORT: String(port),
  LOCAL_DATA_FILE: path.join(root, '.local', `${mode}.json`),
  TEST_JWKS_FILE: path.join(root, '.local', 'jwks.json'),
  OIDC_JWKS_URL: `http://localhost:${port}/__test/jwks`,
  OIDC_ISSUER: 'https://test-issuer.local',
});
await import('./dev-server.mjs');
