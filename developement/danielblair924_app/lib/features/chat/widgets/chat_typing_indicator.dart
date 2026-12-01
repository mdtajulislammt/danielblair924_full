import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';

/// "Daniel is typing…" / "Daniel and Sam are typing…" / "3 runners are typing…"
class ChatTypingIndicator extends StatelessWidget {
  final List<String> names;

  const ChatTypingIndicator({super.key, required this.names});

  static String describe(List<String> names) {
    if (names.isEmpty) return '';
    if (names.length == 1) return '${names.first} is typing…';
    if (names.length == 2) return '${names[0]} and ${names[1]} are typing…';
    return '${names.length} runners are typing…';
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 150),
      child: names.isEmpty
          ? const SizedBox(height: 0, width: double.infinity)
          : Padding(
              key: const ValueKey('typing'),
              padding: const EdgeInsets.fromLTRB(20, 4, 20, 4),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  describe(names),
                  style: const TextStyle(
                    color: AppColors.subtleForeground,
                    fontSize: 12,
                    fontStyle: FontStyle.italic,
                  ),
                ),
              ),
            ),
    );
  }
}
