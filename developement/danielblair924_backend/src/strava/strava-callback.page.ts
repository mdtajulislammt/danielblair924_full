/**
 * Result page for the Strava OAuth callback, shown when the browser cannot hand
 * off to the app automatically (e.g. a desktop browser).
 *
 * Only fixed, server-defined text is rendered: nothing from the query string is
 * echoed into the HTML, so the page cannot be used for reflected XSS.
 */
export type StravaCallbackReason =
  | 'access_denied'
  | 'strava_error'
  | 'missing_code'
  | 'invalid_state'
  | 'missing_scope'
  | 'athlete_already_linked'
  | 'exchange_failed'
  | 'not_configured';

export type StravaCallbackResult =
  { status: 'success' } | { status: 'error'; reason: StravaCallbackReason };

const ERROR_MESSAGES: Record<StravaCallbackReason, string> = {
  access_denied: 'You cancelled the Strava authorization.',
  strava_error: 'Strava reported a problem while authorizing.',
  missing_code: 'Strava did not return an authorization code.',
  invalid_state:
    'This connection link has expired. Please start again from the app.',
  missing_scope:
    'Please allow First Mile Club to view your activities so runs can sync.',
  athlete_already_linked:
    'This Strava account is already linked to another First Mile Club member.',
  exchange_failed:
    'We could not complete the connection with Strava. Please try again.',
  not_configured:
    'Strava syncing is not available right now. Please try again later.',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isMobileUserAgent(userAgent: string | undefined): boolean {
  return /android|iphone|ipad|ipod/i.test(userAgent ?? '');
}

export function renderStravaCallbackPage(
  result: StravaCallbackResult,
  deepLink: string,
): string {
  const success = result.status === 'success';
  const title = success ? 'Strava Connected!' : 'Strava Connection Failed';
  const message = success
    ? 'Your Strava account is linked to First Mile Club. Runs you record on Strava will now sync automatically.'
    : ERROR_MESSAGES[result.reason];
  const accent = success ? '#FC5200' : '#ef4444';
  const href = escapeHtml(deepLink);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · First Mile Club</title>
</head>
<body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#0b0f19;color:#fff;text-align:center;padding:48px 16px;">
  <main style="max-width:440px;margin:auto;padding:32px;border-radius:16px;background:#1e293b;border:1px solid #334155;">
    <h1 style="color:${accent};margin:0 0 12px;font-size:24px;">${title}</h1>
    <p style="color:#cbd5e1;font-size:16px;line-height:1.5;margin:0 0 28px;">${escapeHtml(message)}</p>
    <a href="${href}" style="display:inline-block;padding:14px 28px;border-radius:12px;background:#FC5200;color:#fff;font-weight:600;text-decoration:none;">Return to First Mile Club</a>
    <p style="color:#64748b;font-size:13px;margin:24px 0 0;">On a computer? Open the First Mile Club app on your phone; your connection status updates automatically.</p>
  </main>
</body>
</html>`;
}
