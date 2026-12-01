import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../models/chat_message.dart';

/// Text field + photo + send, with the reply preview above it.
class ChatComposer extends StatefulWidget {
  final bool enabled;
  final ChatMessage? replyingTo;
  final ValueChanged<String> onSend;
  final ValueChanged<String> onChanged;
  final VoidCallback onPickImage;
  final VoidCallback onCancelReply;

  const ChatComposer({
    super.key,
    required this.enabled,
    required this.onSend,
    required this.onChanged,
    required this.onPickImage,
    required this.onCancelReply,
    this.replyingTo,
  });

  @override
  State<ChatComposer> createState() => _ChatComposerState();
}

class _ChatComposerState extends State<ChatComposer> {
  static const _maxLength = 2000;
  final _controller = TextEditingController();
  final _focusNode = FocusNode();

  @override
  void didUpdateWidget(covariant ChatComposer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.replyingTo != null && widget.replyingTo?.id != oldWidget.replyingTo?.id) {
      _focusNode.requestFocus();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    _focusNode.dispose();
    super.dispose();
  }

  void _submit() {
    final text = _controller.text.trim();
    if (text.isEmpty || !widget.enabled) return;
    widget.onSend(text);
    _controller.clear();
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final reply = widget.replyingTo;
    final length = _controller.text.characters.length;
    final canSend = widget.enabled && _controller.text.trim().isNotEmpty && length <= _maxLength;

    return Material(
      color: AppColors.card2,
      child: SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (reply != null)
              Container(
                padding: const EdgeInsets.fromLTRB(16, 8, 4, 8),
                decoration: const BoxDecoration(
                  border: Border(top: BorderSide(color: AppColors.cardBorder)),
                ),
                child: Row(
                  children: [
                    Container(width: 3, height: 32, color: AppColors.primary),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Replying to ${reply.author.name}',
                            style: const TextStyle(color: AppColors.primary, fontSize: 12, fontWeight: FontWeight.w600),
                          ),
                          Text(
                            reply.content ?? (reply.hasImage ? 'Photo' : ''),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: AppColors.subtleForeground, fontSize: 12),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close, size: 18, color: AppColors.subtleForeground),
                      tooltip: 'Cancel reply',
                      onPressed: widget.onCancelReply,
                    ),
                  ],
                ),
              ),
            Container(
              padding: const EdgeInsets.fromLTRB(4, 6, 8, 6),
              decoration: const BoxDecoration(
                border: Border(top: BorderSide(color: AppColors.cardBorder)),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  IconButton(
                    icon: const Icon(Icons.photo_outlined),
                    color: AppColors.primary,
                    disabledColor: AppColors.disabledForeground,
                    tooltip: 'Send a photo',
                    onPressed: widget.enabled ? widget.onPickImage : null,
                  ),
                  Expanded(
                    child: TextField(
                      controller: _controller,
                      focusNode: _focusNode,
                      enabled: widget.enabled,
                      minLines: 1,
                      maxLines: 5,
                      textCapitalization: TextCapitalization.sentences,
                      textInputAction: TextInputAction.newline,
                      style: const TextStyle(color: AppColors.white, fontSize: 15),
                      onChanged: (value) {
                        setState(() {});
                        widget.onChanged(value);
                      },
                      decoration: InputDecoration(
                        hintText: widget.enabled ? 'Message the club…' : 'Chat is unavailable',
                        hintStyle: const TextStyle(color: AppColors.placeholder),
                        filled: true,
                        fillColor: AppColors.input,
                        isDense: true,
                        counterText: '',
                        errorText: length > _maxLength ? 'Keep it under $_maxLength characters' : null,
                        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(20),
                          borderSide: const BorderSide(color: AppColors.inputBorder),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(20),
                          borderSide: const BorderSide(color: AppColors.inputBorder),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(20),
                          borderSide: const BorderSide(color: AppColors.primary),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  IconButton.filled(
                    icon: const Icon(Icons.send_rounded, size: 20),
                    tooltip: 'Send',
                    style: IconButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: AppColors.primaryForeground,
                      disabledBackgroundColor: AppColors.disabled,
                      disabledForegroundColor: AppColors.disabledForeground,
                    ),
                    onPressed: canSend ? _submit : null,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
