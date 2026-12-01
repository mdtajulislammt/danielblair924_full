import 'dart:async';

import 'package:cross_file/cross_file.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../auth/providers/auth_provider.dart';
import '../data/chat_repository.dart';
import '../data/chat_socket_service.dart';
import '../models/chat_message.dart';

enum ChatConnection { connecting, connected, reconnecting, offline, banned, sessionExpired }

class ChatState {
  /// Newest first (index 0 is the bottom of the reversed list).
  final List<ChatMessage> messages;
  final bool isLoading;
  final bool isLoadingMore;
  final bool hasMore;
  final String? nextCursor;
  final String? loadError;
  final ChatConnection connection;
  final int onlineCount;

  /// userId → display name of members currently typing.
  final Map<String, String> typingUsers;
  final ChatMessage? replyingTo;

  /// One-off message for a snackbar (cleared by the UI).
  final String? notice;

  const ChatState({
    this.messages = const [],
    this.isLoading = true,
    this.isLoadingMore = false,
    this.hasMore = false,
    this.nextCursor,
    this.loadError,
    this.connection = ChatConnection.connecting,
    this.onlineCount = 0,
    this.typingUsers = const {},
    this.replyingTo,
    this.notice,
  });

  bool get canSend => connection != ChatConnection.banned && connection != ChatConnection.sessionExpired;

  ChatState copyWith({
    List<ChatMessage>? messages,
    bool? isLoading,
    bool? isLoadingMore,
    bool? hasMore,
    String? nextCursor,
    String? loadError,
    ChatConnection? connection,
    int? onlineCount,
    Map<String, String>? typingUsers,
    ChatMessage? replyingTo,
    String? notice,
    bool clearCursor = false,
    bool clearLoadError = false,
    bool clearReply = false,
    bool clearNotice = false,
  }) {
    return ChatState(
      messages: messages ?? this.messages,
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      hasMore: hasMore ?? this.hasMore,
      nextCursor: clearCursor ? null : (nextCursor ?? this.nextCursor),
      loadError: clearLoadError ? null : (loadError ?? this.loadError),
      connection: connection ?? this.connection,
      onlineCount: onlineCount ?? this.onlineCount,
      typingUsers: typingUsers ?? this.typingUsers,
      replyingTo: clearReply ? null : (replyingTo ?? this.replyingTo),
      notice: clearNotice ? null : (notice ?? this.notice),
    );
  }
}

final chatProvider = NotifierProvider.autoDispose<ChatNotifier, ChatState>(ChatNotifier.new);

class ChatNotifier extends Notifier<ChatState> with WidgetsBindingObserver implements ChatSocketListener {
  /// Messages not acknowledged within this time are marked failed.
  static const sendTimeout = Duration(seconds: 12);

  /// Close the socket if the app stays in the background this long.
  static const backgroundGrace = Duration(seconds: 60);

  late ChatRepository _repo;
  late ChatSocketService _socket;

  bool _hasConnectedOnce = false;
  bool _refreshAttempted = false;
  bool _typingSent = false;
  int _tempCounter = 0;
  Timer? _typingIdleTimer;
  Timer? _backgroundTimer;
  final Map<String, Timer> _sendTimers = {};
  final Map<String, Timer> _typingExpiry = {};

  @override
  ChatState build() {
    _repo = ref.read(chatRepositoryProvider);
    _socket = ref.read(chatSocketServiceProvider);

    WidgetsBinding.instance.addObserver(this);
    ref.onDispose(() {
      WidgetsBinding.instance.removeObserver(this);
      _typingIdleTimer?.cancel();
      _backgroundTimer?.cancel();
      for (final t in [..._sendTimers.values, ..._typingExpiry.values]) {
        t.cancel();
      }
      _socket.disconnect();
    });

    Future.microtask(_start);
    return const ChatState();
  }

  ChatAuthor? get _me {
    final user = ref.read(currentUserProvider);
    if (user == null) return null;
    final name = [user.fname, user.lname].whereType<String>().where((s) => s.trim().isNotEmpty).join(' ');
    return ChatAuthor(
      id: user.id,
      name: name.isNotEmpty ? name : (user.username ?? 'Club Runner'),
      avatarUrl: user.avatarUrl,
      role: user.role,
      memberLabel: user.role == 'ADMIN'
          ? 'Club Admin'
          : user.role == 'SUPERADMIN'
              ? 'Club Founder'
              : 'Club Runner',
    );
  }

  bool isMine(ChatMessage message) => message.author.id == _me?.id;

  Future<void> _start() async {
    await loadInitial();
    if (!ref.mounted) return;
    _socket.connect(this);
  }

  // ---------------------------------------------------------------------------
  // History
  // ---------------------------------------------------------------------------

  Future<void> loadInitial() async {
    state = state.copyWith(isLoading: true, clearLoadError: true);
    try {
      final page = await _repo.fetchMessages();
      if (!ref.mounted) return;
      final local = state.messages.where((m) => m.status != ChatSendStatus.sent).toList();
      state = state.copyWith(
        isLoading: false,
        messages: _merge(page.items, local),
        hasMore: page.hasMore,
        nextCursor: page.nextCursor,
        clearCursor: page.nextCursor == null,
      );
    } catch (error) {
      if (!ref.mounted) return;
      state = state.copyWith(
        isLoading: false,
        loadError: ChatRepository.errorMessage(error, 'Could not load Club Chat. Check your connection and try again.'),
      );
    }
  }

  Future<void> loadOlder() async {
    final cursor = state.nextCursor;
    if (state.isLoadingMore || !state.hasMore || cursor == null) return;
    state = state.copyWith(isLoadingMore: true);
    try {
      final page = await _repo.fetchMessages(cursor: cursor);
      if (!ref.mounted) return;
      state = state.copyWith(
        isLoadingMore: false,
        messages: _merge(state.messages, page.items),
        hasMore: page.hasMore,
        nextCursor: page.nextCursor,
        clearCursor: page.nextCursor == null,
      );
    } catch (error) {
      if (!ref.mounted) return;
      state = state.copyWith(
        isLoadingMore: false,
        notice: ChatRepository.errorMessage(error, 'Could not load older messages.'),
      );
    }
  }

  /// After a reconnect, fetch whatever arrived while we were away.
  Future<void> _catchUp() async {
    final newest = state.messages.where((m) => m.status == ChatSendStatus.sent).firstOrNull;
    if (newest == null) {
      await loadInitial();
      return;
    }
    try {
      final page = await _repo.fetchMessages(after: newest.id);
      if (!ref.mounted) return;
      if (page.hasMore) {
        await loadInitial(); // too much missed: start again from the latest page
      } else {
        state = state.copyWith(messages: _merge(state.messages, page.items));
      }
    } catch (_) {
      // History will be reloaded on the next successful connect.
    }
  }

  // ---------------------------------------------------------------------------
  // Sending
  // ---------------------------------------------------------------------------

  void sendText(String text) {
    final content = text.trim();
    if (content.isEmpty) return;
    _queue(content: content);
  }

  void sendImage(XFile file, {String? caption}) {
    final content = caption?.trim();
    _queue(content: content == null || content.isEmpty ? null : content, localImagePath: file.path);
  }

  void _queue({String? content, String? localImagePath}) {
    final me = _me;
    if (me == null || !state.canSend) return;

    final tempId = 'tmp-${DateTime.now().microsecondsSinceEpoch}-${_tempCounter++}';
    final reply = state.replyingTo;
    final message = ChatMessage(
      id: tempId,
      clientTempId: tempId,
      roomId: clubChatRoom,
      createdAt: DateTime.now(),
      author: me,
      content: content,
      localImagePath: localImagePath,
      status: ChatSendStatus.pending,
      replyTo: reply == null
          ? null
          : ChatReplyPreview(
              id: reply.id,
              userName: reply.author.name,
              content: reply.content,
              hasImage: reply.hasImage,
            ),
    );

    state = state.copyWith(messages: [message, ...state.messages], clearReply: true);
    _stopTyping();
    unawaited(_deliver(message));
  }

  Future<void> retry(String clientTempId) async {
    final message = _findTemp(clientTempId);
    if (message == null || !message.isFailed) return;
    _replaceTemp(clientTempId, (m) => m.copyWith(status: ChatSendStatus.pending, clearError: true));
    await _deliver(_findTemp(clientTempId)!);
  }

  void discardFailed(String clientTempId) {
    state = state.copyWith(messages: state.messages.where((m) => m.clientTempId != clientTempId).toList());
  }

  Future<void> _deliver(ChatMessage message) async {
    final tempId = message.clientTempId!;

    if (!_socket.isConnected) {
      _fail(tempId, 'You are offline. Tap to retry.');
      return;
    }

    var imageUrl = message.imageUrl;
    if (message.localImagePath != null && imageUrl == null) {
      try {
        imageUrl = await _repo.uploadImage(XFile(message.localImagePath!));
        if (!ref.mounted) return;
        _replaceTemp(tempId, (m) => m.copyWith(imageUrl: imageUrl));
      } catch (error) {
        if (!ref.mounted) return;
        _fail(tempId, ChatRepository.errorMessage(error, 'Photo upload failed. Tap to retry.'));
        return;
      }
    }

    _socket.send({
      'roomId': clubChatRoom,
      'clientTempId': tempId,
      if (message.content != null) 'content': message.content,
      if (imageUrl != null) 'imageUrl': imageUrl,
      if (message.replyTo != null) 'replyToId': message.replyTo!.id,
    });

    _sendTimers[tempId]?.cancel();
    _sendTimers[tempId] = Timer(sendTimeout, () {
      _sendTimers.remove(tempId);
      if (_findTemp(tempId)?.isPending == true) {
        _fail(tempId, 'Not delivered. Tap to retry.');
      }
    });
  }

  void _fail(String tempId, String reason) {
    _sendTimers.remove(tempId)?.cancel();
    _replaceTemp(tempId, (m) => m.copyWith(status: ChatSendStatus.failed, errorMessage: reason));
  }

  // ---------------------------------------------------------------------------
  // Other actions
  // ---------------------------------------------------------------------------

  void setReplyTo(ChatMessage message) => state = state.copyWith(replyingTo: message);

  void clearReply() => state = state.copyWith(clearReply: true);

  void clearNotice() => state = state.copyWith(clearNotice: true);

  void deleteMessage(ChatMessage message) {
    if (!_socket.isConnected) {
      state = state.copyWith(notice: 'You are offline. Try again when reconnected.');
      return;
    }
    _socket.deleteMessage(message.id);
  }

  Future<void> reportMessage(ChatMessage message) async {
    try {
      await _repo.reportMessage(message.id);
      if (!ref.mounted) return;
      state = state.copyWith(notice: 'Thanks. A club admin will review this message.');
    } catch (error) {
      if (!ref.mounted) return;
      state = state.copyWith(notice: ChatRepository.errorMessage(error, 'Could not report the message.'));
    }
  }

  /// Call on every composer change; sends typing start/stop at a sensible rate.
  void onComposerChanged(String text) {
    if (!_socket.isConnected) return;
    if (text.trim().isEmpty) {
      _stopTyping();
      return;
    }
    if (!_typingSent) {
      _typingSent = true;
      _socket.typing(clubChatRoom, true);
    }
    _typingIdleTimer?.cancel();
    _typingIdleTimer = Timer(const Duration(seconds: 3), _stopTyping);
  }

  void _stopTyping() {
    _typingIdleTimer?.cancel();
    if (_typingSent) {
      _typingSent = false;
      if (_socket.isConnected) _socket.typing(clubChatRoom, false);
    }
  }

  /// Manual reconnect from the banner.
  void reconnectNow() {
    if (state.connection == ChatConnection.banned) return;
    _refreshAttempted = false;
    state = state.copyWith(connection: ChatConnection.reconnecting);
    _socket.reconnect();
  }

  // ---------------------------------------------------------------------------
  // Socket events
  // ---------------------------------------------------------------------------

  @override
  void onConnected() {
    if (!ref.mounted) return;
    _refreshAttempted = false;
    state = state.copyWith(connection: ChatConnection.connected);
    _socket.join(clubChatRoom);
    if (_hasConnectedOnce) unawaited(_catchUp());
    _hasConnectedOnce = true;
  }

  @override
  void onDisconnected(String reason) {
    if (!ref.mounted) return;
    _typingSent = false;
    if (state.connection == ChatConnection.banned) return;
    // Server-initiated disconnects are not retried automatically by socket.io.
    final connection = reason == 'io server disconnect'
        ? ChatConnection.offline
        : (_backgroundTimer == null ? ChatConnection.reconnecting : ChatConnection.offline);
    state = state.copyWith(connection: connection, typingUsers: const {});
  }

  @override
  void onConnectError(String message) {
    if (!ref.mounted) return;
    if (message == 'chat_banned') {
      state = state.copyWith(connection: ChatConnection.banned);
      return;
    }
    if (message == 'unauthorized') {
      if (_refreshAttempted) {
        state = state.copyWith(connection: ChatConnection.sessionExpired);
        return;
      }
      _refreshAttempted = true;
      unawaited(() async {
        try {
          await _repo.refreshSession(); // interceptor refreshes the stored token
          if (ref.mounted) _socket.reconnect();
        } catch (_) {
          if (ref.mounted) state = state.copyWith(connection: ChatConnection.sessionExpired);
        }
      }());
      return;
    }
    state = state.copyWith(connection: ChatConnection.reconnecting);
  }

  @override
  void onMessage(Map<String, dynamic> json) {
    if (!ref.mounted) return;
    final message = ChatMessage.fromJson(json);
    final typing = Map<String, String>.from(state.typingUsers)..remove(message.author.id);
    state = state.copyWith(messages: _merge(state.messages, [message]), typingUsers: typing);
  }

  @override
  void onAck(String? clientTempId, Map<String, dynamic> json) {
    if (!ref.mounted) return;
    final confirmed = ChatMessage.fromJson(json);
    if (clientTempId != null && _findTemp(clientTempId) != null) {
      _sendTimers.remove(clientTempId)?.cancel();
      final withoutTemp = state.messages.where((m) => m.clientTempId != clientTempId).toList();
      state = state.copyWith(messages: _merge(withoutTemp, [confirmed]));
    } else {
      state = state.copyWith(messages: _merge(state.messages, [confirmed]));
    }
  }

  @override
  void onDeleted(String messageId) {
    if (!ref.mounted) return;
    state = state.copyWith(
      messages: [
        for (final m in state.messages) m.id == messageId ? m.copyWith(isDeleted: true) : m,
      ],
    );
  }

  @override
  void onTyping(String userId, String name, bool isTyping) {
    if (!ref.mounted || userId == _me?.id) return;
    final typing = Map<String, String>.from(state.typingUsers);
    _typingExpiry.remove(userId)?.cancel();
    if (isTyping) {
      typing[userId] = name;
      // Clear stale indicators if the stop event is lost.
      _typingExpiry[userId] = Timer(const Duration(seconds: 6), () => onTyping(userId, name, false));
    } else {
      typing.remove(userId);
    }
    state = state.copyWith(typingUsers: typing);
  }

  @override
  void onOnlineCount(int count) {
    if (!ref.mounted) return;
    state = state.copyWith(onlineCount: count);
  }

  @override
  void onChatError(String code, String message, String? clientTempId) {
    if (!ref.mounted) return;
    if (clientTempId != null && _findTemp(clientTempId) != null) {
      _fail(clientTempId, message);
    }
    if (code == 'chat_banned') {
      state = state.copyWith(connection: ChatConnection.banned, notice: message);
    } else if (clientTempId == null || code == 'rate_limited') {
      state = state.copyWith(notice: message);
    }
  }

  // ---------------------------------------------------------------------------
  // App lifecycle: drop the socket after a while in the background.
  // ---------------------------------------------------------------------------

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    switch (state) {
      case AppLifecycleState.paused:
      case AppLifecycleState.hidden:
        _backgroundTimer ??= Timer(backgroundGrace, () {
          _stopTyping();
          _socket.disconnect();
        });
      case AppLifecycleState.resumed:
        final wasDisconnected = _backgroundTimer != null && !_backgroundTimer!.isActive;
        _backgroundTimer?.cancel();
        _backgroundTimer = null;
        if (wasDisconnected || !_socket.isConnected) {
          if (this.state.connection != ChatConnection.banned) {
            this.state = this.state.copyWith(connection: ChatConnection.reconnecting);
            _socket.reconnect();
          }
        }
      case AppLifecycleState.inactive:
      case AppLifecycleState.detached:
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  ChatMessage? _findTemp(String clientTempId) =>
      state.messages.where((m) => m.clientTempId == clientTempId).firstOrNull;

  void _replaceTemp(String clientTempId, ChatMessage Function(ChatMessage) update) {
    state = state.copyWith(
      messages: [for (final m in state.messages) m.clientTempId == clientTempId ? update(m) : m],
    );
  }

  /// Merge by id (incoming wins), newest first. Unsent local messages stay on top.
  static List<ChatMessage> _merge(List<ChatMessage> current, List<ChatMessage> incoming) {
    final byId = <String, ChatMessage>{for (final m in current) m.id: m};
    for (final m in incoming) {
      byId[m.id] = m;
    }
    final list = byId.values.toList()
      ..sort((a, b) {
        final aLocal = a.status != ChatSendStatus.sent;
        final bLocal = b.status != ChatSendStatus.sent;
        if (aLocal != bLocal) return aLocal ? -1 : 1;
        final byTime = b.createdAt.compareTo(a.createdAt);
        return byTime != 0 ? byTime : b.id.compareTo(a.id);
      });
    return list;
  }
}
