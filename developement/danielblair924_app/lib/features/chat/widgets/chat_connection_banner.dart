import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../providers/chat_provider.dart';

/// Thin status strip shown under the app bar whenever chat is not live.
class ChatConnectionBanner extends StatelessWidget {
  final ChatConnection connection;
  final VoidCallback onRetry;

  const ChatConnectionBanner({super.key, required this.connection, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final (String? text, Color color, bool showRetry) = switch (connection) {
      ChatConnection.connected => (null, AppColors.transparent, false),
      ChatConnection.connecting => ('Connecting to Club Chat…', AppColors.elevated, false),
      ChatConnection.reconnecting => ('Reconnecting…', AppColors.elevated, true),
      ChatConnection.offline => ('You are offline', AppColors.disabled, true),
      ChatConnection.banned => ('You have been removed from Club Chat', AppColors.destructive, false),
      ChatConnection.sessionExpired => ('Your session expired. Please sign in again.', AppColors.destructive, false),
    };

    return AnimatedSize(
      duration: const Duration(milliseconds: 200),
      child: text == null
          ? const SizedBox(width: double.infinity)
          : Material(
              color: color,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                child: Row(
                  children: [
                    if (connection == ChatConnection.connecting || connection == ChatConnection.reconnecting)
                      const Padding(
                        padding: EdgeInsets.only(right: 10),
                        child: SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.primary),
                        ),
                      ),
                    Expanded(
                      child: Text(text, style: const TextStyle(color: AppColors.white, fontSize: 13)),
                    ),
                    if (showRetry)
                      TextButton(
                        onPressed: onRetry,
                        style: TextButton.styleFrom(
                          foregroundColor: AppColors.primary,
                          visualDensity: VisualDensity.compact,
                        ),
                        child: const Text('Retry'),
                      ),
                  ],
                ),
              ),
            ),
    );
  }
}
