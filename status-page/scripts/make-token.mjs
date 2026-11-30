// Prints a local test identity token (valid 1 hour) that the "real" preview server accepts,
// for sending a local check.mjs run to it. Keeps its throwaway key in .local/.
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), '.local');
mkdirSync(dir, { recursive: true });
const keyFile = path.join(dir, 'test-key.pem');
if (!existsSync(keyFile)) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }));
  writeFileSync(path.join(dir, 'jwks.json'), JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'local-key', alg: 'RS256', use: 'sig' }] }));
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = `${b64({ alg: 'RS256', kid: 'local-key' })}.${b64({
  iss: 'https://test-issuer.local', aud: 'uptime-status', repository: 'systems-cyber/uptime-monitor',
  ref: 'refs/heads/main', workflow_ref: 'systems-cyber/uptime-monitor/.github/workflows/uptime.yml@refs/heads/main',
  iat: now, exp: now + 3600,
})}`;
process.stdout.write(`${head}.${sign('sha256', Buffer.from(head), createPrivateKey(readFileSync(keyFile))).toString('base64url')}`);
