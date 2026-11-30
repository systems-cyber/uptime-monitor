// Verifies the identity token GitHub Actions attaches to each check run's results.
// Only the uptime workflow on this repo's main branch can update the status page,
// with no shared secret to manage: GitHub signs the token and we check the signature.

const ISSUER = process.env.OIDC_ISSUER || 'https://token.actions.githubusercontent.com';
const JWKS_URL = process.env.OIDC_JWKS_URL || `${ISSUER}/.well-known/jwks`;
const AUDIENCE = process.env.INGEST_AUDIENCE || 'uptime-status';
const REPOSITORY = process.env.ALLOWED_REPOSITORY || 'systems-cyber/uptime-monitor';
const REF = 'refs/heads/main';
const WORKFLOW = `${REPOSITORY}/.github/workflows/uptime.yml@${REF}`;

let jwks = { fetchedAt: 0, keys: [] };

const fromBase64Url = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

async function signingKey(kid) {
  const stale = Date.now() - jwks.fetchedAt > 60 * 60 * 1000;
  if (stale || !jwks.keys.some((k) => k.kid === kid)) {
    const res = await fetch(JWKS_URL, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`could not fetch signing keys (HTTP ${res.status})`);
    jwks = { fetchedAt: Date.now(), keys: (await res.json()).keys ?? [] };
  }
  const jwk = jwks.keys.find((k) => k.kid === kid);
  if (!jwk) throw new Error('unknown signing key');
  return crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

export async function verifyGitHubToken(token) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3) throw new Error('malformed token');
  const [rawHeader, rawClaims, rawSignature] = parts;
  let header;
  try {
    header = JSON.parse(fromBase64Url(rawHeader).toString());
  } catch {
    throw new Error('malformed token');
  }
  if (header.alg !== 'RS256') throw new Error('unexpected token algorithm');

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    await signingKey(header.kid),
    fromBase64Url(rawSignature),
    new TextEncoder().encode(`${rawHeader}.${rawClaims}`),
  );
  if (!valid) throw new Error('bad signature');

  const claims = JSON.parse(fromBase64Url(rawClaims).toString());
  const now = Math.floor(Date.now() / 1000);
  const audiences = [].concat(claims.aud ?? []);
  if (claims.iss !== ISSUER) throw new Error('wrong issuer');
  if (!audiences.includes(AUDIENCE)) throw new Error('wrong audience');
  if (!(claims.exp > now - 60)) throw new Error('token expired');
  if (claims.nbf && claims.nbf > now + 60) throw new Error('token not valid yet');
  if (claims.repository !== REPOSITORY) throw new Error('wrong repository');
  if (claims.ref !== REF) throw new Error('wrong branch');
  if (claims.workflow_ref && claims.workflow_ref !== WORKFLOW) throw new Error('wrong workflow');
  return claims;
}
