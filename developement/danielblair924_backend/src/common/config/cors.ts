/** Local dashboard origins, allowed only when CORS_ORIGINS is not set outside production. */
const DEV_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
];

/**
 * Browser origins allowed to call the REST API and the socket.io gateways.
 * Driven by CORS_ORIGINS (comma separated). In production nothing is allowed
 * unless it is listed there.
 */
export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (configured.length > 0) return configured;
  return env.NODE_ENV === 'production' ? [] : DEV_ORIGINS;
}

/**
 * CORS origin check shared by Express and socket.io. Requests without an
 * Origin header (mobile apps, curl, server-to-server) are allowed; browsers
 * must come from an allowed origin.
 */
export function checkCorsOrigin(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
): void {
  if (!origin || allowedOrigins().includes(origin)) {
    callback(null, true);
    return;
  }
  // Not allowed: answer without CORS headers (the browser blocks it) instead of
  // throwing, which would turn every such request into a 500.
  callback(null, false);
}
