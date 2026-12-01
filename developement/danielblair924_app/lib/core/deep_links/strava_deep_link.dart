/// Result of the Strava OAuth hand-off back into the app:
/// `firstmileclub://strava-connected?status=success`
/// `firstmileclub://strava-connected?status=error&reason=<code>`
class StravaDeepLinkResult {
  final bool success;
  final String message;

  const StravaDeepLinkResult({required this.success, required this.message});
}

const stravaDeepLinkScheme = 'firstmileclub';
const stravaDeepLinkHost = 'strava-connected';

const _errorMessages = <String, String>{
  'access_denied': 'Strava connection was cancelled.',
  'strava_error': 'Strava reported a problem. Please try again.',
  'missing_code': 'Strava did not complete the authorization. Please try again.',
  'invalid_state': 'That connection link expired. Please tap Connect Strava again.',
  'missing_scope':
      'Please allow First Mile Club to view your activities so your runs can sync.',
  'athlete_already_linked':
      'This Strava account is already linked to another First Mile Club member.',
  'exchange_failed': 'We could not finish connecting to Strava. Please try again.',
  'not_configured': 'Strava syncing is not available right now.',
};

/// Parses a Strava hand-off link, or returns null for any other link.
StravaDeepLinkResult? parseStravaDeepLink(Uri uri) {
  if (uri.scheme != stravaDeepLinkScheme || uri.host != stravaDeepLinkHost) {
    return null;
  }

  if (uri.queryParameters['status'] == 'success') {
    return const StravaDeepLinkResult(
      success: true,
      message: 'Strava connected! Your runs will now sync automatically.',
    );
  }

  final reason = uri.queryParameters['reason'] ?? '';
  return StravaDeepLinkResult(
    success: false,
    message: _errorMessages[reason] ?? 'Strava connection failed. Please try again.',
  );
}
