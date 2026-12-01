import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/avatar.dart';
import '../../../core/widgets/cached_image.dart';
import '../../../core/widgets/local_file_image.dart';
import '../../../core/widgets/zoomable_image_viewer.dart';
import '../models/chat_message.dart';

/// One chat message. Mine: right-aligned, lime. Others: left, dark card with avatar.
class ChatMessageBubble extends StatelessWidget {
  final ChatMessage message;
  final bool isMine;

  /// Hide avatar/name when the previous message is from the same author.
  final bool showAuthor;
  final VoidCallback onLongPress;
  final VoidCallback? onRetry;

  const ChatMessageBubble({
    super.key,
    required this.message,
    required this.isMine,
    required this.onLongPress,
    this.showAuthor = true,
    this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    final bubbleColor = isMine ? AppColors.primary : AppColors.card;
    final textColor = isMine ? AppColors.primaryForeground : AppColors.white;
    final subtleColor = isMine ? AppColors.primaryForeground.withValues(alpha: 0.7) : AppColors.subtleForeground;
    final maxWidth = MediaQuery.sizeOf(context).width * 0.75;

    final bubble = GestureDetector(
      onLongPress: message.isDeleted ? null : onLongPress,
      onTap: message.isFailed ? onRetry : null,
      child: Container(
        constraints: BoxConstraints(maxWidth: maxWidth),
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 6),
        decoration: BoxDecoration(
          color: message.isDeleted ? AppColors.card2 : bubbleColor,
          border: isMine && !message.isDeleted ? null : Border.all(color: AppColors.cardBorder),
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(16),
            topRight: const Radius.circular(16),
            bottomLeft: Radius.circular(isMine ? 16 : 4),
            bottomRight: Radius.circular(isMine ? 4 : 16),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (!isMine && showAuthor) _AuthorLine(author: message.author),
            if (message.replyTo != null && !message.isDeleted) _ReplyQuote(reply: message.replyTo!, isMine: isMine),
            if (message.isDeleted)
              const Text(
                'Message deleted',
                style: TextStyle(color: AppColors.mutedForeground, fontStyle: FontStyle.italic, fontSize: 14),
              )
            else ...[
              if (message.hasImage) _ImageContent(message: message),
              if (message.content != null && message.content!.isNotEmpty)
                Padding(
                  padding: EdgeInsets.only(top: message.hasImage ? 6 : 0),
                  child: SelectableText.rich(
                    TextSpan(text: message.content),
                    style: TextStyle(color: textColor, fontSize: 15, height: 1.3),
                  ),
                ),
            ],
            const SizedBox(height: 2),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  DateFormat('HH:mm').format(message.createdAt),
                  style: TextStyle(color: subtleColor, fontSize: 11),
                ),
                if (isMine) ...[
                  const SizedBox(width: 4),
                  _StatusIcon(status: message.status, color: subtleColor),
                ],
              ],
            ),
          ],
        ),
      ),
    );

    return Padding(
      padding: EdgeInsets.only(top: showAuthor ? 8 : 2, left: 12, right: 12),
      child: Column(
        crossAxisAlignment: isMine ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: isMine ? MainAxisAlignment.end : MainAxisAlignment.start,
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              if (!isMine)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: showAuthor
                      ? Avatar(imageUrl: message.author.avatarUrl, name: message.author.name, radius: 16)
                      : const SizedBox(width: 32),
                ),
              Flexible(child: bubble),
            ],
          ),
          if (message.isFailed)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: InkWell(
                onTap: onRetry,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.error_outline, size: 14, color: AppColors.error),
                    const SizedBox(width: 4),
                    Text(
                      message.errorMessage ?? 'Not delivered. Tap to retry.',
                      style: const TextStyle(color: AppColors.error, fontSize: 12),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _AuthorLine extends StatelessWidget {
  final ChatAuthor author;

  const _AuthorLine({required this.author});

  @override
  Widget build(BuildContext context) {
    final isAdmin = author.role == 'ADMIN' || author.role == 'SUPERADMIN';
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Wrap(
        spacing: 6,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          Text(
            author.name,
            style: const TextStyle(color: AppColors.primary, fontWeight: FontWeight.w600, fontSize: 13),
          ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
            decoration: BoxDecoration(
              color: isAdmin ? AppColors.secondary.withValues(alpha: 0.15) : AppColors.elevated,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Text(
              author.badgeCount > 0 ? '${author.memberLabel} · ${author.badgeCount} 🏅' : author.memberLabel,
              style: TextStyle(
                color: isAdmin ? AppColors.secondary : AppColors.subtleForeground,
                fontSize: 10,
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _ReplyQuote extends StatelessWidget {
  final ChatReplyPreview reply;
  final bool isMine;

  const _ReplyQuote({required this.reply, required this.isMine});

  @override
  Widget build(BuildContext context) {
    final color = isMine ? AppColors.primaryForeground : AppColors.primary;
    return Container(
      margin: const EdgeInsets.only(bottom: 6),
      padding: const EdgeInsets.fromLTRB(8, 4, 8, 4),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: isMine ? 0.08 : 0.25),
        border: Border(left: BorderSide(color: color, width: 3)),
        borderRadius: BorderRadius.circular(6),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(reply.userName, style: TextStyle(color: color, fontWeight: FontWeight.w600, fontSize: 12)),
          Text(
            reply.summary,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: isMine ? AppColors.primaryForeground.withValues(alpha: 0.8) : AppColors.subtleForeground,
              fontSize: 12,
              fontStyle: reply.isDeleted ? FontStyle.italic : FontStyle.normal,
            ),
          ),
        ],
      ),
    );
  }
}

class _ImageContent extends StatelessWidget {
  final ChatMessage message;

  const _ImageContent({required this.message});

  @override
  Widget build(BuildContext context) {
    final local = message.localImagePath;
    final image = local != null
        ? LocalFileImage(path: local, width: 220, height: 220, fit: BoxFit.cover)
        : CachedImage(imgUrl: message.imageUrl!, width: 220, height: 220, fit: BoxFit.cover);

    return GestureDetector(
      onTap: () => ZoomableImageViewer.open(context, imageUrl: message.imageUrl, localPath: local),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Stack(
          alignment: Alignment.center,
          children: [
            image,
            if (message.isPending && message.imageUrl == null)
              Container(
                width: 220,
                height: 220,
                color: Colors.black38,
                child: const Center(child: CircularProgressIndicator(color: AppColors.white, strokeWidth: 2)),
              ),
          ],
        ),
      ),
    );
  }
}

class _StatusIcon extends StatelessWidget {
  final ChatSendStatus status;
  final Color color;

  const _StatusIcon({required this.status, required this.color});

  @override
  Widget build(BuildContext context) {
    return switch (status) {
      ChatSendStatus.pending => Icon(Icons.schedule, size: 12, color: color, semanticLabel: 'Sending'),
      ChatSendStatus.failed => const Icon(Icons.error, size: 12, color: AppColors.error, semanticLabel: 'Not delivered'),
      ChatSendStatus.sent => Icon(Icons.done, size: 12, color: color, semanticLabel: 'Sent'),
    };
  }
}
