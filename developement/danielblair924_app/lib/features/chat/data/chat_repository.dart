import 'package:cross_file/cross_file.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/api_endpoints.dart';
import '../models/chat_message.dart';

const clubChatRoom = 'club-general';

final chatRepositoryProvider = Provider<ChatRepository>((ref) {
  return ChatRepository(ref.watch(apiClientProvider));
});

/// REST side of Club Chat: history pages and image upload.
class ChatRepository {
  final ApiClient _api;

  ChatRepository(this._api);

  /// Newest first. `cursor` = load older; `after` = catch up after reconnect.
  Future<ChatPage> fetchMessages({String? cursor, String? after, int limit = 30}) async {
    final response = await _api.get<Map<String, dynamic>>(
      ApiEndpoints.chatMessages,
      queryParameters: {
        'roomId': clubChatRoom,
        'limit': limit,
        if (cursor != null) 'cursor': cursor,
        if (after != null) 'after': after,
      },
    );
    final data = response.data?['data'];
    return ChatPage.fromJson(Map<String, dynamic>.from(data as Map? ?? const {}));
  }

  /// Uploads a photo and returns the server path to send in the message.
  Future<String> uploadImage(XFile file) async {
    final response = await _api.uploadFile<Map<String, dynamic>>(ApiEndpoints.chatMedia, file: file);
    final url = (response.data?['data'] as Map?)?['imageUrl']?.toString();
    if (url == null || url.isEmpty) {
      throw Exception('Upload did not return an image');
    }
    return url;
  }

  Future<void> reportMessage(String messageId, {String? reason}) async {
    await _api.post(ApiEndpoints.chatReport(messageId), data: {if (reason != null) 'reason': reason});
  }

  /// Forces a token refresh through the auth interceptor (used when the socket
  /// handshake reports the token as expired).
  Future<void> refreshSession() async {
    await _api.get(ApiEndpoints.me);
  }

  static String errorMessage(Object error, String fallback) {
    if (error is DioException) {
      final message = error.response?.data is Map ? (error.response?.data as Map)['message'] : null;
      if (message is String && message.isNotEmpty) return message;
      if (message is List && message.isNotEmpty) return message.first.toString();
    }
    return fallback;
  }
}
