import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../core/theme/app_colors.dart';

class ChatDateSeparator extends StatelessWidget {
  final DateTime date;

  const ChatDateSeparator({super.key, required this.date});

  static bool isSameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;

  static String label(DateTime date, {DateTime? now}) {
    final today = now ?? DateTime.now();
    if (isSameDay(date, today)) return 'Today';
    if (isSameDay(date, today.subtract(const Duration(days: 1)))) return 'Yesterday';
    if (today.difference(date).inDays < 7) return DateFormat('EEEE').format(date);
    return DateFormat('d MMM yyyy').format(date);
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Center(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          decoration: BoxDecoration(
            color: AppColors.card,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.cardBorder),
          ),
          child: Text(
            label(date),
            style: const TextStyle(color: AppColors.subtleForeground, fontSize: 12, fontWeight: FontWeight.w500),
          ),
        ),
      ),
    );
  }
}
