/**
 * Strava configuration is read from environment variables only.
 * There are deliberately no fallback values: if a required variable is missing,
 * Strava features are disabled (endpoints answer 503) instead of running with
 * an insecure default.
 */
export interface StravaConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  webhookVerifyToken: string;
  webhookCallbackUrl?: string;
  deepLinkScheme: string;
}

export const REQUIRED_STRAVA_ENV = [
  'STRAVA_CLIENT_ID',
  'STRAVA_CLIENT_SECRET',
  'STRAVA_REDIRECT_URI',
  'STRAVA_WEBHOOK_VERIFY_TOKEN',
] as const;

export function missingStravaEnv(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  return REQUIRED_STRAVA_ENV.filter((key) => !env[key]?.trim());
}

/** Returns the Strava config, or null when any required variable is missing. */
export function loadStravaConfig(
  env: NodeJS.ProcessEnv = process.env,
): StravaConfig | null {
  if (missingStravaEnv(env).length > 0) return null;

  return {
    clientId: env.STRAVA_CLIENT_ID!.trim(),
    clientSecret: env.STRAVA_CLIENT_SECRET!.trim(),
    redirectUri: env.STRAVA_REDIRECT_URI!.trim(),
    webhookVerifyToken: env.STRAVA_WEBHOOK_VERIFY_TOKEN!.trim(),
    webhookCallbackUrl: env.STRAVA_WEBHOOK_CALLBACK_URL?.trim() || undefined,
    deepLinkScheme: env.APP_DEEP_LINK_SCHEME?.trim() || 'firstmileclub',
  };
}
