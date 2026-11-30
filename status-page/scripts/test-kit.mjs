// Shared by the local tests and the demo seeder: a throwaway signing key that imitates
// GitHub's identity tokens, so the real verification code can be exercised locally.
import { generateKeyPairSync, sign } from 'node:crypto';
import { writeFileSync } from 'node:fs';

export const TEST_ISSUER = 'https://test-issuer.local';

export function makeSigner(jwksFile) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  writeFileSync(jwksFile, JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' }] }));
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return (overrides = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: TEST_ISSUER,
      aud: 'uptime-status',
      repository: 'systems-cyber/uptime-monitor',
      ref: 'refs/heads/main',
      workflow_ref: 'systems-cyber/uptime-monitor/.github/workflows/uptime.yml@refs/heads/main',
      iat: now,
      exp: now + 300,
      ...overrides,
    };
    const head = `${b64({ alg: 'RS256', kid: 'test-key', typ: 'JWT' })}.${b64(claims)}`;
    return `${head}.${sign('sha256', Buffer.from(head), privateKey).toString('base64url')}`;
  };
}

export function serverEnv(port, dir) {
  return {
    PORT: String(port),
    LOCAL_DATA_FILE: `${dir}/data.json`,
    TEST_JWKS_FILE: `${dir}/jwks.json`,
    OIDC_JWKS_URL: `http://localhost:${port}/__test/jwks`,
    OIDC_ISSUER: TEST_ISSUER,
  };
}
