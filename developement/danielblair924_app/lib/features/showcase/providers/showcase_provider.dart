import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/showcase_repository.dart';
import '../models/product.dart';

/// Selected category chip; null means "All".
final showcaseCategoryProvider = NotifierProvider.autoDispose<ShowcaseCategoryNotifier, ProductCategory?>(
  ShowcaseCategoryNotifier.new,
);

class ShowcaseCategoryNotifier extends Notifier<ProductCategory?> {
  @override
  ProductCategory? build() => null;

  void select(ProductCategory? category) => state = category;
}

final showcaseProductsProvider = FutureProvider.autoDispose<List<Product>>((ref) async {
  final category = ref.watch(showcaseCategoryProvider);
  try {
    return await ref.watch(showcaseRepositoryProvider).fetchProducts(category: category);
  } on DioException catch (e) {
    final message = e.response?.data is Map ? (e.response?.data as Map)['message']?.toString() : null;
    throw ShowcaseLoadException(message ?? 'Could not load the Club Showcase. Check your connection and try again.');
  }
});

class ShowcaseLoadException implements Exception {
  final String message;
  const ShowcaseLoadException(this.message);

  @override
  String toString() => message;
}
