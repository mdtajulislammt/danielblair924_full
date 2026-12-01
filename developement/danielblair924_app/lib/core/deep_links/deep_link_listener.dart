import 'dart:async';

import 'package:app_links/app_links.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/profile/providers/strava_sync_provider.dart';
import 'strava_deep_link.dart';

/// Root messenger so app-wide events (like deep links) can show a snackbar
/// regardless of which screen is on top.
final rootScaffoldMessengerKey = GlobalKey<ScaffoldMessengerState>();

/// Listens for incoming app links (including the one that launched the app)
/// and reacts to the Strava OAuth hand-off.
class DeepLinkListener extends ConsumerStatefulWidget {
  final Widget child;

  /// Override the link source (used in tests). Defaults to [AppLinks].
  final Stream<Uri>? links;

  const DeepLinkListener({super.key, required this.child, this.links});

  @override
  ConsumerState<DeepLinkListener> createState() => _DeepLinkListenerState();
}

class _DeepLinkListenerState extends ConsumerState<DeepLinkListener> {
  StreamSubscription<Uri>? _subscription;

  @override
  void initState() {
    super.initState();
    try {
      final links = widget.links ?? AppLinks().uriLinkStream;
      _subscription = links.listen(
        _handleLink,
        onError: (Object error) => debugPrint('Deep link error: $error'),
      );
    } catch (error) {
      // No platform implementation (e.g. widget tests): deep links are simply unavailable.
      debugPrint('Deep links unavailable: $error');
    }
  }

  void _handleLink(Uri uri) {
    final strava = parseStravaDeepLink(uri);
    if (strava == null) return;

    // Re-fetch connection status for any screen currently showing it.
    ref.invalidate(stravaSyncProvider);

    final colors = Theme.of(context).colorScheme;
    rootScaffoldMessengerKey.currentState
      ?..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(strava.message),
          backgroundColor: strava.success ? const Color(0xFFFC5200) : colors.error,
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 4),
        ),
      );
  }

  @override
  void dispose() {
    _subscription?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
