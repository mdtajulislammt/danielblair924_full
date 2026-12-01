import 'dart:async';

import 'package:first_mile_club/core/deep_links/deep_link_listener.dart';
import 'package:first_mile_club/core/deep_links/strava_deep_link.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('parseStravaDeepLink', () {
    test('recognises a successful connection', () {
      final result = parseStravaDeepLink(
        Uri.parse('firstmileclub://strava-connected?status=success'),
      );
      expect(result?.success, isTrue);
    });

    test('maps error reasons to friendly messages', () {
      final result = parseStravaDeepLink(
        Uri.parse('firstmileclub://strava-connected?status=error&reason=missing_scope'),
      );
      expect(result?.success, isFalse);
      expect(result?.message, contains('view your activities'));
    });

    test('falls back to a generic message for unknown reasons', () {
      final result = parseStravaDeepLink(
        Uri.parse('firstmileclub://strava-connected?status=error&reason=???'),
      );
      expect(result?.message, 'Strava connection failed. Please try again.');
    });

    test('ignores unrelated links', () {
      expect(parseStravaDeepLink(Uri.parse('https://firstmileclub.co.uk/')), isNull);
      expect(parseStravaDeepLink(Uri.parse('firstmileclub://other')), isNull);
    });
  });

  testWidgets('DeepLinkListener shows a snackbar for the Strava hand-off',
      (tester) async {
    final links = StreamController<Uri>();
    addTearDown(links.close);

    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          scaffoldMessengerKey: rootScaffoldMessengerKey,
          home: DeepLinkListener(
            links: links.stream,
            child: const Scaffold(body: Text('Profile')),
          ),
        ),
      ),
    );

    links.add(Uri.parse('firstmileclub://strava-connected?status=success'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));

    expect(find.textContaining('Strava connected!'), findsOneWidget);
  });
}
