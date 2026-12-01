import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/shimmer_loading.dart';
import '../models/chat_message.dart';
import '../providers/chat_provider.dart';
import '../widgets/chat_composer.dart';
import '../widgets/chat_connection_banner.dart';
import '../widgets/chat_date_separator.dart';
import '../widgets/chat_message_bubble.dart';
import '../widgets/chat_typing_indicator.dart';

class ClubChatScreen extends ConsumerStatefulWidget {
  const ClubChatScreen({super.key});

  @override
  ConsumerState<ClubChatScreen> createState() => _ClubChatScreenState();
}

class _ClubChatScreenState extends ConsumerState<ClubChatScreen> {
  final _scrollController = ScrollController();
  final _picker = ImagePicker();

  @override
  void initState() {
    super.initState();
    _scrollController.addListener(_onScroll);
  }

  @override
  void dispose() {
    _scrollController
      ..removeListener(_onScroll)
      ..dispose();
    super.dispose();
  }

  /// The list is reversed, so the "end" of the scroll extent is the oldest message.
  void _onScroll() {
    final position = _scrollController.position;
    if (position.pixels >= position.maxScrollExtent - 300) {
      ref.read(chatProvider.notifier).loadOlder();
    }
  }

  Future<void> _pickImage() async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      backgroundColor: AppColors.card,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_library_outlined, color: AppColors.primary),
              title: const Text('Choose from gallery'),
              onTap: () => Navigator.pop(context, ImageSource.gallery),
            ),
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined, color: AppColors.primary),
              title: const Text('Take a photo'),
              onTap: () => Navigator.pop(context, ImageSource.camera),
            ),
          ],
        ),
      ),
    );
    if (source == null) return;

    try {
      final file = await _picker.pickImage(source: source, imageQuality: 80, maxWidth: 1600);
      if (file != null) ref.read(chatProvider.notifier).sendImage(file);
    } catch (_) {
      _showSnack('Could not open your photos. Check app permissions.');
    }
  }

  Future<void> _showActions(ChatMessage message) async {
    final notifier = ref.read(chatProvider.notifier);
    final mine = notifier.isMine(message);
    final sent = message.status == ChatSendStatus.sent;

    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: AppColors.card,
      builder: (sheetContext) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (sent)
              ListTile(
                leading: const Icon(Icons.reply, color: AppColors.primary),
                title: const Text('Reply'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  notifier.setReplyTo(message);
                },
              ),
            if (message.content != null && message.content!.isNotEmpty)
              ListTile(
                leading: const Icon(Icons.copy, color: AppColors.primary),
                title: const Text('Copy text'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  Clipboard.setData(ClipboardData(text: message.content!));
                  _showSnack('Copied');
                },
              ),
            if (mine && sent)
              ListTile(
                leading: const Icon(Icons.delete_outline, color: AppColors.destructive),
                title: const Text('Delete message', style: TextStyle(color: AppColors.destructive)),
                onTap: () {
                  Navigator.pop(sheetContext);
                  _confirmDelete(message);
                },
              ),
            if (mine && message.isFailed)
              ListTile(
                leading: const Icon(Icons.delete_outline, color: AppColors.destructive),
                title: const Text('Discard message', style: TextStyle(color: AppColors.destructive)),
                onTap: () {
                  Navigator.pop(sheetContext);
                  notifier.discardFailed(message.clientTempId!);
                },
              ),
            if (!mine && sent)
              ListTile(
                leading: const Icon(Icons.flag_outlined, color: AppColors.warning),
                title: const Text('Report message'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  notifier.reportMessage(message);
                },
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _confirmDelete(ChatMessage message) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('Delete message?'),
        content: const Text('It will be removed for everyone in Club Chat.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Delete', style: TextStyle(color: AppColors.destructive)),
          ),
        ],
      ),
    );
    if (confirmed == true) ref.read(chatProvider.notifier).deleteMessage(message);
  }

  void _showSnack(String message) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message), behavior: SnackBarBehavior.floating));
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(chatProvider.select((s) => s.notice), (_, notice) {
      if (notice == null) return;
      _showSnack(notice);
      ref.read(chatProvider.notifier).clearNotice();
    });

    final state = ref.watch(chatProvider);
    final notifier = ref.read(chatProvider.notifier);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        titleSpacing: 0,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Club Chat', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 18)),
            if (state.connection == ChatConnection.connected)
              Row(
                children: [
                  Container(
                    width: 8,
                    height: 8,
                    decoration: const BoxDecoration(color: AppColors.primary, shape: BoxShape.circle),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    '${state.onlineCount} online',
                    style: const TextStyle(color: AppColors.subtleForeground, fontSize: 12),
                  ),
                ],
              ),
          ],
        ),
      ),
      body: Column(
        children: [
          ChatConnectionBanner(connection: state.connection, onRetry: notifier.reconnectNow),
          Expanded(child: _buildBody(state, notifier)),
          ChatTypingIndicator(names: state.typingUsers.values.toList()),
          ChatComposer(
            enabled: state.canSend,
            replyingTo: state.replyingTo,
            onSend: notifier.sendText,
            onChanged: notifier.onComposerChanged,
            onPickImage: _pickImage,
            onCancelReply: notifier.clearReply,
          ),
        ],
      ),
    );
  }

  Widget _buildBody(ChatState state, ChatNotifier notifier) {
    if (state.isLoading && state.messages.isEmpty) {
      return const Padding(
        padding: EdgeInsets.all(16),
        child: ShimmerList(itemCount: 8, itemHeight: 56),
      );
    }

    if (state.loadError != null && state.messages.isEmpty) {
      return _CenteredMessage(
        icon: Icons.wifi_off_rounded,
        title: 'Club Chat is unavailable',
        body: state.loadError!,
        actionLabel: 'Try again',
        onAction: notifier.loadInitial,
      );
    }

    if (state.messages.isEmpty) {
      return const _CenteredMessage(
        icon: Icons.forum_outlined,
        title: 'Start the conversation',
        body: 'Share your latest run, ask about upcoming events, or cheer on a fellow club runner.',
      );
    }

    final messages = state.messages;
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: notifier.loadInitial,
      child: ListView.builder(
        controller: _scrollController,
        reverse: true,
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.only(bottom: 8),
        itemCount: messages.length + (state.hasMore ? 1 : 0),
        itemBuilder: (context, index) {
          if (index == messages.length) {
            return const Padding(
              padding: EdgeInsets.all(16),
              child: Center(
                child: SizedBox(
                  width: 20,
                  height: 20,
                  child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.primary),
                ),
              ),
            );
          }

          final message = messages[index];
          final older = index + 1 < messages.length ? messages[index + 1] : null;
          final newDay = older == null || !ChatDateSeparator.isSameDay(older.createdAt, message.createdAt);
          final sameAuthorAsOlder = !newDay &&
              older.author.id == message.author.id &&
              message.createdAt.difference(older.createdAt).inMinutes < 5;

          return Column(
            key: ValueKey(message.clientTempId ?? message.id),
            children: [
              if (newDay) ChatDateSeparator(date: message.createdAt),
              ChatMessageBubble(
                message: message,
                isMine: notifier.isMine(message),
                showAuthor: !sameAuthorAsOlder,
                onLongPress: () => _showActions(message),
                onRetry: message.clientTempId == null ? null : () => notifier.retry(message.clientTempId!),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _CenteredMessage extends StatelessWidget {
  final IconData icon;
  final String title;
  final String body;
  final String? actionLabel;
  final VoidCallback? onAction;

  const _CenteredMessage({
    required this.icon,
    required this.title,
    required this.body,
    this.actionLabel,
    this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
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
    );
  }
}
