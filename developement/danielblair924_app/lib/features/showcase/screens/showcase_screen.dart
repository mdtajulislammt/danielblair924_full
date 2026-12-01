import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/router/app_routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/shimmer_loading.dart';
import '../models/product.dart';
import '../providers/showcase_provider.dart';
import '../widgets/product_card.dart';

/// Club merchandise showcase: browse only, members inquire to buy.
class ShowcaseScreen extends ConsumerWidget {
  const ShowcaseScreen({super.key});

  static const _gridDelegate = SliverGridDelegateWithFixedCrossAxisCount(
    crossAxisCount: 2,
    mainAxisSpacing: 12,
    crossAxisSpacing: 12,
    childAspectRatio: 0.68,
  );

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final selected = ref.watch(showcaseCategoryProvider);
    final products = ref.watch(showcaseProductsProvider);

    Future<void> refresh() => ref.refresh(showcaseProductsProvider.future).then((_) {}, onError: (_) {});

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        title: const Text('Club Showcase', style: TextStyle(fontWeight: FontWeight.w600)),
      ),
      body: Column(
        children: [
          SizedBox(
            height: 52,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              children: [
                _CategoryChip(
                  label: 'All',
                  selected: selected == null,
                  onTap: () => ref.read(showcaseCategoryProvider.notifier).select(null),
                ),
                for (final category in ProductCategory.values)
                  _CategoryChip(
                    label: category.label,
                    selected: selected == category,
                    onTap: () => ref.read(showcaseCategoryProvider.notifier).select(category),
                  ),
              ],
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              color: AppColors.primary,
              onRefresh: refresh,
              child: products.when(
                loading: () => GridView.builder(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.all(16),
                  gridDelegate: _gridDelegate,
                  itemCount: 6,
                  itemBuilder: (_, _) => ShimmerBox(borderRadius: BorderRadius.circular(16)),
                ),
                error: (error, _) => _Message(
                  icon: Icons.wifi_off_rounded,
                  title: 'Showcase unavailable',
                  body: error.toString(),
                  actionLabel: 'Try again',
                  onAction: () => ref.invalidate(showcaseProductsProvider),
                ),
                data: (items) => items.isEmpty
                    ? _Message(
                        icon: Icons.shopping_bag_outlined,
                        title: selected == null ? 'No club gear yet' : 'No ${selected.label.toLowerCase()} yet',
                        body: 'New First Mile Club merchandise will appear here. Pull down to refresh.',
                      )
                    : GridView.builder(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
                        gridDelegate: _gridDelegate,
                        itemCount: items.length,
                        itemBuilder: (context, index) => ProductCard(
                          product: items[index],
                          onTap: () => context.push(AppRoutes.clubShowcaseProduct, extra: items[index]),
                        ),
                      ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CategoryChip extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback onTap;

  const _CategoryChip({required this.label, required this.selected, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: ChoiceChip(
        label: Text(label),
        selected: selected,
        onSelected: (_) => onTap(),
        showCheckmark: false,
        selectedColor: AppColors.primary,
        backgroundColor: AppColors.card,
        side: BorderSide(color: selected ? AppColors.primary : AppColors.cardBorder),
        labelStyle: TextStyle(
          color: selected ? AppColors.primaryForeground : AppColors.white,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

/// Empty / error state. Scrollable so pull-to-refresh still works.
class _Message extends StatelessWidget {
  final IconData icon;
  final String title;
  final String body;
  final String? actionLabel;
  final VoidCallback? onAction;

  const _Message({required this.icon, required this.title, required this.body, this.actionLabel, this.onAction});

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) => SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: constraints.maxHeight),
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(32),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(icon, size: 48, color: AppColors.primary),
                  const SizedBox(height: 12),
                  Text(
                    title,
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: AppColors.white, fontSize: 18, fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 6),
                  Text(body, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.subtleForeground)),
                  if (actionLabel != null && onAction != null) ...[
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: onAction,
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: AppColors.primaryForeground,
                      ),
                      child: Text(actionLabel!),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
