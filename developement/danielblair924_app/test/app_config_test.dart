import 'package:first_mile_club/core/constants/app_config.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  String? noEnv(String _) => null;

  group('AppConfig.resolveServerBaseUrl', () {
    test('dart-define wins and trailing slashes are removed', () {
      expect(
        AppConfig.resolveServerBaseUrl(
          define: 'https://bapi.firstmileclub.co.uk/api/',
          isRelease: true,
          readEnv: (_) => 'http://localhost:4000/api',
        ),
        'https://bapi.firstmileclub.co.uk/api',
      );
    });

    test('release without API_BASE_URL fails instead of falling back to localhost', () {
      expect(
        () => AppConfig.resolveServerBaseUrl(define: '', isRelease: true, readEnv: noEnv),
        throwsA(isA<StateError>()),
      );
    });

    test('release rejects http and local hosts', () {
      for (final url in ['http://bapi.firstmileclub.co.uk/api', 'https://localhost:4000/api', 'https://10.0.2.2/api']) {
        expect(
          () => AppConfig.resolveServerBaseUrl(define: url, isRelease: true, readEnv: noEnv),
          throwsA(isA<StateError>()),
          reason: url,
        );
      }
    });

    test('debug builds may use a local http backend from .env', () {
      expect(
        AppConfig.resolveServerBaseUrl(
          define: '',
          isRelease: false,
          readEnv: (key) => key == 'SERVER_BASE_URL_DEV' ? 'http://10.0.2.2:4000/api' : null,
        ),
        'http://10.0.2.2:4000/api',
      );
    });
  });
}
