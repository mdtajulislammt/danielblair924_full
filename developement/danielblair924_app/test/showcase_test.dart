import 'package:first_mile_club/core/network/api_client.dart';
import 'package:first_mile_club/core/network/token_storage.dart';
import 'package:first_mile_club/features/showcase/showcase.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

Product sampleProduct({
  String id = 'p1',
  String title = 'First Mile Club Tee',
  ProductCategory category = ProductCategory.apparel,
  List<String> sizes = const ['S', 'M'],
  String? externalUrl,
}) =>
    Product(
      id: id,
      title: title,
      price: 25,
      category: category,
      images: const [],
      sizes: sizes,
      externalUrl: externalUrl,
      description: 'Technical running tee',
    );

class FakeShowcaseRepository extends ShowcaseRepository {
  FakeShowcaseRepository(this.products)
      : super(ApiClient(tokenStorage: TokenStorage(), baseUrl: 'http://test.local/api'));

  final List<Product> products;
  final requested = <ProductCategory?>[];
  Object? error;

  @override
  Future<List<Product>> fetchProducts({ProductCategory? category}) async {
    requested.add(category);
    if (error != null) throw error!;
    return products.where((p) => category == null || p.category == category).toList();
  }
}

void main() {
  group('Product', () {
    test('parses the API shape and formats GBP', () {
      final product = Product.fromJson({
        'id': 'p1',
        'title': 'Club Hoodie',
        'price': 45.5,
        'currency': 'GBP',
        'category': 'APPAREL',
        'imageUrl': '/uploads/products/hoodie.jpg',
        'images': ['/uploads/products/hoodie.jpg', '/uploads/products/hoodie-back.jpg'],
        'sizes': ['M', 'L'],
        'externalUrl': '',
        'isFeatured': true,
      });

      expect(product.category, ProductCategory.apparel);
      expect(product.formattedPrice, '£45.50');
      expect(product.coverImage, '/uploads/products/hoodie.jpg');
      expect(product.images, hasLength(2));
      expect(product.externalUrl, isNull);
      expect(product.isFeatured, isTrue);
    });

    test('builds the inquiry email with subject, price and size', () {
      final uri = buildInquiryMailto(email: 'club@example.test', product: sampleProduct(), size: 'M');

      expect(uri.scheme, 'mailto');
      expect(uri.path, 'club@example.test');
      expect(uri.toString(), contains('subject=Merchandise%20inquiry%3A%20First%20Mile%20Club%20Tee'));
      expect(Uri.decodeComponent(uri.toString()), contains('Size: M'));
      expect(Uri.decodeComponent(uri.toString()), contains('£25.00'));
    });
  });

  void usePhoneSize(WidgetTester tester) {
    tester.view.physicalSize = const Size(1170, 2532);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
  }

  Widget app(FakeShowcaseRepository repo, Widget home) => ProviderScope(
        overrides: [showcaseRepositoryProvider.overrideWithValue(repo)],
        child: MaterialApp(home: home),
      );

  testWidgets('shows products and filters by category chip', (tester) async {
    final repo = FakeShowcaseRepository([
      sampleProduct(),
      sampleProduct(id: 'p2', title: 'Finisher Medal', category: ProductCategory.medals, sizes: const []),
    ]);
    await tester.pumpWidget(app(repo, const ShowcaseScreen()));
    await tester.pumpAndSettle();

    expect(find.text('First Mile Club Tee'), findsOneWidget);
    expect(find.text('Finisher Medal'), findsOneWidget);
    expect(find.text('£25.00'), findsNWidgets(2));

    await tester.tap(find.widgetWithText(ChoiceChip, 'Medals'));
    await tester.pumpAndSettle();

    expect(repo.requested.last, ProductCategory.medals);
    expect(find.text('First Mile Club Tee'), findsNothing);
    expect(find.text('Finisher Medal'), findsOneWidget);
  });

  testWidgets('shows the empty state for a category with no products', (tester) async {
    final repo = FakeShowcaseRepository([sampleProduct()]);
    await tester.pumpWidget(app(repo, const ShowcaseScreen()));
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(ChoiceChip, 'Accessories'));
    await tester.pumpAndSettle();

    expect(find.text('No accessories yet'), findsOneWidget);
  });

  testWidgets('shows an error with retry', (tester) async {
    final repo = FakeShowcaseRepository([])..error = const ShowcaseLoadException('Server unavailable');
    await tester.pumpWidget(app(repo, const ShowcaseScreen()));
    await tester.pumpAndSettle();

    expect(find.text('Showcase unavailable'), findsOneWidget);
    repo.error = null;
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('No club gear yet'), findsOneWidget);
  });

  testWidgets('detail page: sizes, View link, and no Inquire button without a club email', (tester) async {
    usePhoneSize(tester);
    final repo = FakeShowcaseRepository([]);
    await tester.pumpWidget(app(
      repo,
      ProductDetailScreen(product: sampleProduct(externalUrl: 'https://shop.example/tee')),
    ));
    await tester.pumpAndSettle();

    expect(find.text('First Mile Club Tee'), findsOneWidget);
    expect(find.widgetWithText(ChoiceChip, 'M'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('View'), 200);
    expect(find.text('View'), findsOneWidget);
    // CLUB_EMAIL is not configured in tests, so no dead "Inquire to Buy" button.
    expect(find.text('Inquire to Buy'), findsNothing);
  });

  testWidgets('detail page explains how to buy when no email or link is set', (tester) async {
    usePhoneSize(tester);
    await tester.pumpWidget(app(FakeShowcaseRepository([]), ProductDetailScreen(product: sampleProduct())));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Interested? Ask a club admin at your next run.'), 200);

    expect(find.text('Interested? Ask a club admin at your next run.'), findsOneWidget);
  });
}
