import 'package:flutter/material.dart';

import 'cached_image.dart';
import 'local_file_image.dart';

/// Full-screen, pinch-to-zoom photo viewer.
class ZoomableImageViewer extends StatelessWidget {
  final String? imageUrl;
  final String? localPath;

  const ZoomableImageViewer({super.key, this.imageUrl, this.localPath});

  static Future<void> open(BuildContext context, {String? imageUrl, String? localPath}) {
    return Navigator.of(context).push(
      MaterialPageRoute<void>(
        fullscreenDialog: true,
        builder: (_) => ZoomableImageViewer(imageUrl: imageUrl, localPath: localPath),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        leading: IconButton(
          icon: const Icon(Icons.close),
          tooltip: 'Close',
          onPressed: () => Navigator.of(context).pop(),
        ),
      ),
      body: Center(
        child: InteractiveViewer(
          minScale: 1,
          maxScale: 5,
          child: localPath != null
              ? LocalFileImage(path: localPath!, fit: BoxFit.contain)
              : CachedImage(imgUrl: imageUrl ?? '', fit: BoxFit.contain),
        ),
      ),
    );
  }
}
