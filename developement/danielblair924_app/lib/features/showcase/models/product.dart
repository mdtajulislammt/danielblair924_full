import 'package:intl/intl.dart';

enum ProductCategory {
  apparel('APPAREL', 'Apparel'),
  accessories('ACCESSORIES', 'Accessories'),
  medals('MEDALS', 'Medals');

  const ProductCategory(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static ProductCategory? fromApi(String? value) {
    for (final c in values) {
      if (c.apiValue == value) return c;
    }
    return null;
  }
}

class Product {
  final String id;
  final String title;
  final String? description;
  final double price;
  final String currency;
  final ProductCategory? category;

  /// Main image first, then gallery images.
  final List<String> images;
  final List<String> sizes;
  final String? externalUrl;
  final bool isFeatured;

  const Product({
    required this.id,
    required this.title,
    required this.price,
    required this.images,
    this.description,
    this.currency = 'GBP',
    this.category,
    this.sizes = const [],
    this.externalUrl,
    this.isFeatured = false,
  });

  factory Product.fromJson(Map<String, dynamic> json) {
    final main = json['imageUrl']?.toString();
    final images = (json['images'] as List?)?.map((e) => e.toString()).toList() ??
        [if (main != null) main, ...((json['galleryImages'] as List?) ?? []).map((e) => e.toString())];
    return Product(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      description: json['description'] as String?,
      price: (json['price'] as num?)?.toDouble() ?? double.tryParse(json['price']?.toString() ?? '') ?? 0,
      currency: json['currency']?.toString() ?? 'GBP',
      category: ProductCategory.fromApi(json['category']?.toString()),
      images: images.where((e) => e.isNotEmpty).toList(),
      sizes: (json['sizes'] as List?)?.map((e) => e.toString()).toList() ?? const [],
      externalUrl: (json['externalUrl'] as String?)?.trim().isEmpty == true ? null : json['externalUrl'] as String?,
      isFeatured: json['isFeatured'] == true,
    );
  }

  String? get coverImage => images.isEmpty ? null : images.first;

  /// e.g. "£25.00"
  String get formattedPrice => NumberFormat.simpleCurrency(locale: 'en_GB', name: currency).format(price);
}
