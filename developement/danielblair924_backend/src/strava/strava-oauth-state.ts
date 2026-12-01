import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Signed OAuth `state` for the Strava connect flow.
 *
 * The callback is opened by the runner's browser without our JWT, so the state
 * is the only thing tying the Strava authorization back to a First Mile Club
 * account. A raw userId would let anyone link their Strava account to someone
 * else's profile, so the state is HMAC-signed with JWT_SECRET and expires.
 *
 * Format: base64url(JSON payload) + "." + base64url(HMAC-SHA256 signature)
 */
const STATE_TTL_MS = 10 * 60 * 1000;

interface StatePayload {
  uid: string;
  exp: number;
  n: string;
}

function signingKey(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured');
  }
  return secret;
}

function sign(data: string): string {
  return createHmac('sha256', signingKey())
    .update(`strava-oauth:${data}`)
    .digest('base64url');
}

export function createOAuthState(userId: string, now = Date.now()): string {
  const payload: StatePayload = {
    uid: userId,
    exp: now + STATE_TTL_MS,
    n: randomBytes(8).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

/** Returns the userId if the state is authentic and unexpired, otherwise null. */
export function verifyOAuthState(
  state: string | undefined,
  now = Date.now(),
): string | null {
  if (!state || typeof state !== 'string') return null;

  const [encoded, signature] = state.split('.');
  if (!encoded || !signature) return null;

  const expected = Buffer.from(sign(encoded));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as StatePayload;
    if (!payload.uid || typeof payload.exp !== 'number' || payload.exp < now)
      return null;
    return payload.uid;
  } catch {
    return null;
  }
}
