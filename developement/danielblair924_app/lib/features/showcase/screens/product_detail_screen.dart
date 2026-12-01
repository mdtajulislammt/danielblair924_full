import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/constants/app_config.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/cached_image.dart';
import '../../../core/widgets/zoomable_image_viewer.dart';
import '../models/product.dart';

/// Builds the "Inquire to Buy" email link.
Uri buildInquiryMailto({required String email, required Product product, String? size}) {
  final subject = 'Merchandise inquiry: ${product.title}';
  final body = StringBuffer()
    ..writeln('Hi First Mile Club,')
    ..writeln()
    ..writeln("I'd like to buy: ${product.title} (${product.formattedPrice})")
    ..writeln(size != null ? 'Size: $size' : (product.sizes.isNotEmpty ? 'Size: ' : ''))
    ..writeln()
    ..writeln('Thanks!');
  // Encode manually: mail apps show "+" literally if spaces are form-encoded.
  return Uri.parse(
    'mailto:$email?subject=${Uri.encodeComponent(subject)}&body=${Uri.encodeComponent(body.toString())}',
  );
}

class ProductDetailScreen extends StatefulWidget {
  final Product? product;

  const ProductDetailScreen({super.key, required this.product});

  @override
  State<ProductDetailScreen> createState() => _ProductDetailScreenState();
}

class _ProductDetailScreenState extends State<ProductDetailScreen> {
  final _pageController = PageController();
  int _page = 0;
  String? _size;

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  Future<void> _open(Uri uri, String failure) async {
    var opened = false;
    try {
      opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      opened = false;
    }
    if (!opened && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(failure), behavior: SnackBarBehavior.floating),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final product = widget.product;
    if (product == null) {
      return Scaffold(
        appBar: AppBar(),
        body: const Center(
          child: Text('This product is no longer available.', style: TextStyle(color: AppColors.subtleForeground)),
        ),
      );
    }

    final email = AppConfig.clubEmail;
    final externalUrl = product.externalUrl == null ? null : Uri.tryParse(product.externalUrl!);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(backgroundColor: AppColors.background, title: Text(product.category?.label ?? 'Club Showcase')),
      body: ListView(
        padding: const EdgeInsets.only(bottom: 24),
        children: [
          AspectRatio(
            aspectRatio: 1,
            child: product.images.isEmpty
                ? const ColoredBox(
                    color: AppColors.elevated,
                    child: Icon(Icons.shopping_bag_outlined, color: AppColors.primary, size: 64),
                  )
                : Stack(
                    children: [
                      PageView.builder(
                        controller: _pageController,
                        itemCount: product.images.length,
                        onPageChanged: (i) => setState(() => _page = i),
                        itemBuilder: (context, i) => GestureDetector(
                          onTap: () => ZoomableImageViewer.open(context, imageUrl: product.images[i]),
                          child: CachedImage(imgUrl: product.images[i], fit: BoxFit.cover),
                        ),
                      ),
                      if (product.images.length > 1)
                        Positioned(
                          bottom: 12,
                          left: 0,
                          right: 0,
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              for (var i = 0; i < product.images.length; i++)
                                AnimatedContainer(
                                  duration: const Duration(milliseconds: 200),
                                  margin: const EdgeInsets.symmetric(horizontal: 3),
                                  width: i == _page ? 18 : 7,
                                  height: 7,
                                  decoration: BoxDecoration(
                                    color: i == _page ? AppColors.primary : AppColors.white.withValues(alpha: 0.5),
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                ),
                            ],
                          ),
                        ),
                    ],
                  ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  product.title,
                  style: const TextStyle(color: AppColors.white, fontSize: 22, fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 6),
                Text(
                  product.formattedPrice,
                  style: const TextStyle(color: AppColors.primary, fontSize: 20, fontWeight: FontWeight.w700),
                ),
                if (product.sizes.isNotEmpty) ...[
                  const SizedBox(height: 20),
                  const Text('Sizes', style: TextStyle(color: AppColors.subtleForeground, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final size in product.sizes)
                        ChoiceChip(
                          label: Text(size),
                          selected: _size == size,
                          showCheckmark: false,
                          onSelected: (on) => setState(() => _size = on ? size : null),
                          selectedColor: AppColors.primary,
                          backgroundColor: AppColors.card,
                          side: BorderSide(color: _size == size ? AppColors.primary : AppColors.cardBorder),
                          labelStyle: TextStyle(
                            color: _size == size ? AppColors.primaryForeground : AppColors.white,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                    ],
                  ),
                ],
                if (product.description != null && product.description!.trim().isNotEmpty) ...[
                  const SizedBox(height: 20),
                  Text(
                    product.description!,
                    style: const TextStyle(color: AppColors.subtleForeground, fontSize: 15, height: 1.5),
                  ),
                ],
                const SizedBox(height: 28),
                if (email != null)
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      icon: const Icon(Icons.mail_outline),
                      label: const Text('Inquire to Buy'),
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: AppColors.primaryForeground,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
                      ),
                      onPressed: () => _open(
                        buildInquiryMailto(email: email, product: product, size: _size),
                        'No email app found. Email the club at $email.',
                      ),
                    ),
                  ),
                if (externalUrl != null) ...[
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      icon: const Icon(Icons.open_in_new),
                      label: const Text('View'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: AppColors.primary,
                        side: const BorderSide(color: AppColors.primary),
                        padding: const EdgeInsets.symmetric(vertical: 14),
                      ),
                      onPressed: () => _open(externalUrl, 'Could not open the link.'),
                    ),
                  ),
                ],
                if (email == null && externalUrl == null)
                  const Text(
                    'Interested? Ask a club admin at your next run.',
                    style: TextStyle(color: AppColors.subtleForeground),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
