import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import '../../../core/network/api_client.dart';
import '../../../core/network/token_storage.dart';

/// Events from the Club Chat socket, in the order the UI needs them.
abstract class ChatSocketListener {
  void onConnected();
  void onDisconnected(String reason);
  void onConnectError(String message);
  void onMessage(Map<String, dynamic> message);
  void onAck(String? clientTempId, Map<String, dynamic> message);
  void onDeleted(String messageId);
  void onTyping(String userId, String name, bool isTyping);
  void onOnlineCount(int count);
  void onChatError(String code, String message, String? clientTempId);
}

/// Transport abstraction so the chat state can be tested without a server.
abstract class ChatSocketService {
  bool get isConnected;
  void connect(ChatSocketListener listener);
  void reconnect();
  void disconnect();
  void join(String roomId);
  void send(Map<String, dynamic> payload);
  void typing(String roomId, bool isTyping);
  void deleteMessage(String messageId);
  void dispose();
}

final chatSocketServiceProvider = Provider<ChatSocketService>((ref) {
  final service = SocketIoChatService(ref.watch(tokenStorageProvider));
  ref.onDispose(service.dispose);
  return service;
});

class SocketIoChatService implements ChatSocketService {
  final TokenStorage _tokenStorage;
  io.Socket? _socket;

  SocketIoChatService(this._tokenStorage);

  @override
  bool get isConnected => _socket?.connected ?? false;

  @override
  void connect(ChatSocketListener listener) {
    _socket?.dispose();

    final socket = io.io(
      '${ApiClient.serverOrigin}/chat',
      io.OptionBuilder()
          .setPath('/socket.io')
          .setTransports(['websocket'])
          // Read the token on every (re)connect so a refreshed token is used.
          .setAuthFn((callback) async {
            final token = await _tokenStorage.getAccessToken();
            callback({'token': token ?? ''});
          })
          .enableReconnection()
          .setReconnectionDelay(1000)
          .setReconnectionDelayMax(15000)
          .setRandomizationFactor(0.5)
          .enableForceNew()
          .disableAutoConnect()
          .build(),
    );

    Map<String, dynamic> asMap(dynamic data) =>
        data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{};

    socket
      ..onConnect((_) => listener.onConnected())
      ..onDisconnect((reason) => listener.onDisconnected(reason?.toString() ?? ''))
      ..onConnectError((err) {
        final message = err is Map ? err['message']?.toString() : err?.toString();
        listener.onConnectError(message ?? 'connection_error');
      })
      ..on('chat:message', (data) => listener.onMessage(asMap(data)))
      ..on('chat:ack', (data) {
        final map = asMap(data);
        listener.onAck(map['clientTempId'] as String?, asMap(map['message']));
      })
      ..on('chat:deleted', (data) => listener.onDeleted(asMap(data)['messageId']?.toString() ?? ''))
      ..on('chat:typing', (data) {
        final map = asMap(data);
        listener.onTyping(
          map['userId']?.toString() ?? '',
          map['name']?.toString() ?? 'Someone',
          map['isTyping'] == true,
        );
      })
      ..on('chat:online_count', (data) => listener.onOnlineCount((asMap(data)['count'] as num?)?.toInt() ?? 0))
      ..on('chat:error', (data) {
        final map = asMap(data);
        listener.onChatError(
          map['code']?.toString() ?? 'server_error',
          map['message']?.toString() ?? 'Something went wrong',
          map['clientTempId'] as String?,
        );
      });

    _socket = socket;
    socket.connect();
  }

  @override
  void reconnect() {
    final socket = _socket;
    if (socket == null || socket.connected) return;
    socket.connect();
  }

  @override
  void disconnect() => _socket?.disconnect();

  @override
  void join(String roomId) => _socket?.emit('chat:join', {'roomId': roomId});

  @override
  void send(Map<String, dynamic> payload) => _socket?.emit('chat:send', payload);

  @override
  void typing(String roomId, bool isTyping) =>
      _socket?.emit('chat:typing', {'roomId': roomId, 'isTyping': isTyping});

  @override
  void deleteMessage(String messageId) => _socket?.emit('chat:delete', {'messageId': messageId});

  @override
  void dispose() {
    _socket?.dispose();
    _socket = null;
  }
}
