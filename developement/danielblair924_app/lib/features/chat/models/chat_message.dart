/// Delivery state of a message on this device.
enum ChatSendStatus { sent, pending, failed }

class ChatAuthor {
  final String id;
  final String name;
  final String? avatarUrl;
  final String role;

  /// Membership label shown next to the name, e.g. "Club Admin".
  final String memberLabel;
  final int badgeCount;

  const ChatAuthor({
    required this.id,
    required this.name,
    this.avatarUrl,
    this.role = 'MEMBER',
    this.memberLabel = 'Club Runner',
    this.badgeCount = 0,
  });

  factory ChatAuthor.fromJson(Map<String, dynamic> json) => ChatAuthor(
        id: json['id']?.toString() ?? '',
        name: json['name']?.toString() ?? 'Club Runner',
        avatarUrl: json['avatarUrl'] as String?,
        role: json['role']?.toString() ?? 'MEMBER',
        memberLabel: json['memberLabel']?.toString() ?? 'Club Runner',
        badgeCount: (json['badgeCount'] as num?)?.toInt() ?? 0,
      );
}

class ChatReplyPreview {
  final String id;
  final String? content;
  final bool hasImage;
  final bool isDeleted;
  final String userName;

  const ChatReplyPreview({
    required this.id,
    required this.userName,
    this.content,
    this.hasImage = false,
    this.isDeleted = false,
  });

  factory ChatReplyPreview.fromJson(Map<String, dynamic> json) => ChatReplyPreview(
        id: json['id']?.toString() ?? '',
        content: json['content'] as String?,
        hasImage: json['hasImage'] == true,
        isDeleted: json['isDeleted'] == true,
        userName: json['userName']?.toString() ?? 'Club Runner',
      );

  String get summary {
    if (isDeleted) return 'Message deleted';
    if (content != null && content!.isNotEmpty) return content!;
    return hasImage ? 'Photo' : '';
  }
}

class ChatMessage {
  /// Server id, or the client temp id while the message is pending.
  final String id;
  final String roomId;
  final String? content;
  final String? imageUrl;
  final bool isDeleted;
  final DateTime createdAt;
  final ChatAuthor author;
  final ChatReplyPreview? replyTo;

  /// Set for messages sent from this device (optimistic UI).
  final String? clientTempId;
  final ChatSendStatus status;

  /// Local file path while an image is uploading / failed to upload.
  final String? localImagePath;
  final String? errorMessage;

  const ChatMessage({
    required this.id,
    required this.roomId,
    required this.createdAt,
    required this.author,
    this.content,
    this.imageUrl,
    this.isDeleted = false,
    this.replyTo,
    this.clientTempId,
    this.status = ChatSendStatus.sent,
    this.localImagePath,
    this.errorMessage,
  });

  factory ChatMessage.fromJson(Map<String, dynamic> json) => ChatMessage(
        id: json['id']?.toString() ?? '',
        roomId: json['roomId']?.toString() ?? 'club-general',
        content: json['content'] as String?,
        imageUrl: json['imageUrl'] as String?,
        isDeleted: json['isDeleted'] == true,
        createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? '')?.toLocal() ?? DateTime.now(),
        author: ChatAuthor.fromJson(Map<String, dynamic>.from(json['user'] as Map? ?? const {})),
        replyTo: json['replyTo'] is Map
            ? ChatReplyPreview.fromJson(Map<String, dynamic>.from(json['replyTo'] as Map))
            : null,
      );

  bool get isPending => status == ChatSendStatus.pending;
  bool get isFailed => status == ChatSendStatus.failed;
  bool get hasImage => imageUrl != null || localImagePath != null;

  ChatMessage copyWith({
    String? id,
    String? content,
    String? imageUrl,
    bool? isDeleted,
    ChatSendStatus? status,
    String? errorMessage,
    bool clearImage = false,
    bool clearError = false,
  }) {
    return ChatMessage(
      id: id ?? this.id,
      roomId: roomId,
      createdAt: createdAt,
      author: author,
      replyTo: replyTo,
      clientTempId: clientTempId,
      localImagePath: clearImage ? null : localImagePath,
      content: isDeleted == true ? null : (content ?? this.content),
      imageUrl: clearImage || isDeleted == true ? null : (imageUrl ?? this.imageUrl),
      isDeleted: isDeleted ?? this.isDeleted,
      status: status ?? this.status,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class ChatPage {
  final List<ChatMessage> items;
  final String? nextCursor;
  final bool hasMore;

  const ChatPage({required this.items, this.nextCursor, this.hasMore = false});

  factory ChatPage.fromJson(Map<String, dynamic> json) => ChatPage(
        items: (json['items'] as List? ?? const [])
            .map((e) => ChatMessage.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList(),
        nextCursor: json['nextCursor'] as String?,
        hasMore: json['hasMore'] == true,
      );
}
