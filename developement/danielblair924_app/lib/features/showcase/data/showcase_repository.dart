import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/api_endpoints.dart';
import '../models/product.dart';

final showcaseRepositoryProvider = Provider<ShowcaseRepository>((ref) {
  return ShowcaseRepository(ref.watch(apiClientProvider));
});

class ShowcaseRepository {
  final ApiClient _api;

  ShowcaseRepository(this._api);

  Future<List<Product>> fetchProducts({ProductCategory? category}) async {
    final response = await _api.get<Map<String, dynamic>>(
      ApiEndpoints.products,
      queryParameters: {if (category != null) 'category': category.apiValue},
    );
    final data = response.data?['data'];
    return (data as List? ?? const [])
        .map((e) => Product.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }
}
