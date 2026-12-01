import 'package:flutter/foundation.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';

class AppConfig {
  static const appName = 'First Mile Club';
  static const appShortName = 'First Mile Club';
  static const bundleID = '';

  // Backend **************************************************************
  static const useProductionServerInDebug = false;

  /// Release builds: `--dart-define=API_BASE_URL=https://bapi.firstmileclub.co.uk/api`
  static const _apiBaseUrlDefine = String.fromEnvironment('API_BASE_URL');

  /// REST base URL (ends with `/api`). The socket.io origin is derived from it.
  ///
  /// Order: `--dart-define=API_BASE_URL`, then `.env` in debug/profile builds.
  /// Release builds never fall back to localhost or plain http.
  static final String serverBaseUrl = resolveServerBaseUrl(
    define: _apiBaseUrlDefine,
    isRelease: kReleaseMode,
    readEnv: (key) {
      try {
        return dotenv.env[key];
      } catch (_) {
        return null; // .env not loaded
      }
    },
  );

  @visibleForTesting
  static String resolveServerBaseUrl({
    required String define,
    required bool isRelease,
    required String? Function(String key) readEnv,
  }) {
    String clean(String url) => url.trim().replaceFirst(RegExp(r'/+$'), '');

    if (define.trim().isNotEmpty) {
      return _checkedForRelease(clean(define), isRelease);
    }

    final key = !isRelease && kDebugMode && !useProductionServerInDebug ? 'SERVER_BASE_URL_DEV' : 'SERVER_BASE_URL';
    final fromEnv = readEnv(key);
    if (fromEnv == null || fromEnv.trim().isEmpty) {
      throw StateError(
        isRelease
            ? 'API_BASE_URL is not set. Build with --dart-define=API_BASE_URL=https://bapi.firstmileclub.co.uk/api'
            : 'Missing required env variable: $key',
      );
    }
    return _checkedForRelease(clean(fromEnv), isRelease);
  }

  static String _checkedForRelease(String url, bool isRelease) {
    if (!isRelease) return url;
    final uri = Uri.tryParse(url);
    final host = uri?.host ?? '';
    final isLocal = host == 'localhost' || host == '127.0.0.1' || host == '10.0.2.2' || host.isEmpty;
    if (uri == null || uri.scheme != 'https' || isLocal) {
      throw StateError('Release builds need an https API_BASE_URL (got "$url").');
    }
    return url;
  }

  /// Club contact address for "Inquire to Buy" in the Club Showcase.
  /// Set with `--dart-define=CLUB_EMAIL=...` (or CLUB_EMAIL in `.env` for
  /// development). When unset, the inquiry button is hidden.
  static String? get clubEmail {
    const fromDefine = String.fromEnvironment('CLUB_EMAIL');
    if (fromDefine.isNotEmpty) return fromDefine;
    try {
      final value = dotenv.env['CLUB_EMAIL']?.trim();
      return (value == null || value.isEmpty) ? null : value;
    } catch (_) {
      return null; // .env not loaded (e.g. tests)
    }
  }

}
