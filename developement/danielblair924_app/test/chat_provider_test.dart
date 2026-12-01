import 'package:cross_file/cross_file.dart';
import 'package:first_mile_club/core/network/api_client.dart';
import 'package:first_mile_club/core/network/token_storage.dart';
import 'package:first_mile_club/features/auth/models/auth_model.dart';
import 'package:first_mile_club/features/auth/providers/auth_provider.dart';
import 'package:first_mile_club/features/chat/chat.dart';
import 'package:first_mile_club/features/chat/widgets/chat_typing_indicator.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> serverMessage(
  String id, {
  String userId = 'other-1',
  String name = 'Sam Runner',
  String? content,
  DateTime? at,
}) =>
    {
      'id': id,
      'roomId': 'club-general',
      'type': 'TEXT',
      'content': content ?? 'Message $id',
      'imageUrl': null,
      'isDeleted': false,
      'createdAt': (at ?? DateTime.utc(2026, 12, 1, 10)).toIso8601String(),
      'user': {'id': userId, 'name': name, 'role': 'MEMBER', 'memberLabel': 'Club Runner', 'badgeCount': 2},
      'replyTo': null,
    };

class FakeSocket implements ChatSocketService {
  bool connected = false;
  ChatSocketListener? listener;
  final sent = <Map<String, dynamic>>[];
  final joined = <String>[];
  final typingEvents = <bool>[];
  final deleted = <String>[];
  int reconnects = 0;

  @override
  bool get isConnected => connected;
  @override
  void connect(ChatSocketListener l) => listener = l;
  @override
  void reconnect() => reconnects++;
  @override
  void disconnect() => connected = false;
  @override
  void join(String roomId) => joined.add(roomId);
  @override
  void send(Map<String, dynamic> payload) => sent.add(payload);
  @override
  void typing(String roomId, bool isTyping) => typingEvents.add(isTyping);
  @override
  void deleteMessage(String messageId) => deleted.add(messageId);
  @override
  void dispose() {}

  void simulateConnect() {
    connected = true;
    listener!.onConnected();
  }
}

class FakeRepo extends ChatRepository {
  FakeRepo() : super(ApiClient(tokenStorage: TokenStorage(), baseUrl: 'http://test.local/api'));

  ChatPage initial = const ChatPage(items: []);
  ChatPage older = const ChatPage(items: []);
  ChatPage missed = const ChatPage(items: []);
  final calls = <String>[];
  bool refreshFails = false;

  @override
  Future<ChatPage> fetchMessages({String? cursor, String? after, int limit = 30}) async {
    if (cursor != null) {
      calls.add('older:$cursor');
      return older;
    }
    if (after != null) {
      calls.add('after:$after');
      return missed;
    }
    calls.add('initial');
    return initial;
  }

  @override
  Future<String> uploadImage(XFile file) async => '/uploads/chat/0f8fad5b-d9cb-469f-a165-70867728950e.png';

  @override
  Future<void> reportMessage(String messageId, {String? reason}) async => calls.add('report:$messageId');

  @override
  Future<void> refreshSession() async {
    calls.add('refresh');
    if (refreshFails) throw Exception('refresh failed');
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeSocket socket;
  late FakeRepo repo;
  late ProviderContainer container;

  const me = UserModel(id: 'me-1', email: 'me@example.test', fname: 'Daniel', role: 'MEMBER', status: 'ACTIVE');

  Future<void> settle() async {
    for (var i = 0; i < 5; i++) {
      await Future<void>.delayed(Duration.zero);
    }
  }

  Future<ChatNotifier> start() async {
    container = ProviderContainer(
      overrides: [
        chatRepositoryProvider.overrideWithValue(repo),
        chatSocketServiceProvider.overrideWithValue(socket),
        currentUserProvider.overrideWithValue(me),
      ],
    );
    container.listen(chatProvider, (_, _) {});
    await settle();
    return container.read(chatProvider.notifier);
  }

  ChatState read() => container.read(chatProvider);

  setUp(() {
    socket = FakeSocket();
    repo = FakeRepo();
  });

  tearDown(() => container.dispose());

  test('loads history, connects and joins the club room', () async {
    repo.initial = ChatPage(items: [ChatMessage.fromJson(serverMessage('m1'))], hasMore: true, nextCursor: 'm1');
    await start();

    expect(read().isLoading, isFalse);
    expect(read().messages.single.id, 'm1');
    expect(socket.listener, isNotNull);

    socket.simulateConnect();
    expect(read().connection, ChatConnection.connected);
    expect(socket.joined, ['club-general']);
  });

  test('optimistic send is replaced by the server message on ack', () async {
    final notifier = await start();
    socket.simulateConnect();

    notifier.sendText('  Saturday 10K anyone?  ');
    await settle();

    final pending = read().messages.first;
    expect(pending.status, ChatSendStatus.pending);
    expect(pending.content, 'Saturday 10K anyone?');
    expect(socket.sent.single['clientTempId'], pending.clientTempId);

    socket.listener!.onAck(
      pending.clientTempId,
      serverMessage('srv-1', userId: 'me-1', name: 'Daniel', content: 'Saturday 10K anyone?'),
    );

    expect(read().messages, hasLength(1));
    expect(read().messages.single.id, 'srv-1');
    expect(read().messages.single.status, ChatSendStatus.sent);
  });

  test('a server error marks the message failed, and retry resends it', () async {
    final notifier = await start();
    socket.simulateConnect();
    notifier.sendText('hello');
    await settle();
    final tempId = read().messages.first.clientTempId!;

    socket.listener!.onChatError('rate_limited', 'You are sending messages too quickly.', tempId);
    expect(read().messages.first.status, ChatSendStatus.failed);
    expect(read().notice, 'You are sending messages too quickly.');

    await notifier.retry(tempId);
    expect(read().messages.first.status, ChatSendStatus.pending);
    expect(socket.sent, hasLength(2));
  });

  test('sending while offline fails immediately without emitting', () async {
    final notifier = await start();
    notifier.sendText('hello');
    await settle();

    expect(read().messages.first.status, ChatSendStatus.failed);
    expect(socket.sent, isEmpty);
  });

  test('photo messages upload first, then send the image path', () async {
    final notifier = await start();
    socket.simulateConnect();

    notifier.sendImage(XFile('/tmp/run.jpg'));
    await settle();

    expect(socket.sent.single['imageUrl'], '/uploads/chat/0f8fad5b-d9cb-469f-a165-70867728950e.png');
  });

  test('incoming messages are de-duplicated and deletions hide content', () async {
    await start();
    socket.simulateConnect();

    socket.listener!.onMessage(serverMessage('m1'));
    socket.listener!.onMessage(serverMessage('m1'));
    expect(read().messages, hasLength(1));

    socket.listener!.onDeleted('m1');
    expect(read().messages.single.isDeleted, isTrue);
    expect(read().messages.single.content, isNull);
  });

  test('shows typing for other members only', () async {
    await start();
    socket.listener!.onTyping('other-1', 'Sam Runner', true);
    socket.listener!.onTyping('me-1', 'Daniel', true);
    expect(read().typingUsers, {'other-1': 'Sam Runner'});

    socket.listener!.onTyping('other-1', 'Sam Runner', false);
    expect(read().typingUsers, isEmpty);
  });

  test('catches up on missed messages after reconnecting', () async {
    repo.initial = ChatPage(items: [ChatMessage.fromJson(serverMessage('m1'))]);
    await start();
    socket.simulateConnect();

    socket.listener!.onDisconnected('transport close');
    expect(read().connection, ChatConnection.reconnecting);

    repo.missed = ChatPage(
      items: [ChatMessage.fromJson(serverMessage('m2', at: DateTime.utc(2026, 12, 1, 11)))],
    );
    socket.simulateConnect();
    await settle();

    expect(repo.calls, contains('after:m1'));
    expect(read().messages.map((m) => m.id), ['m2', 'm1']);
  });

  test('refreshes the session once on an expired token, then gives up', () async {
    await start();

    socket.listener!.onConnectError('unauthorized');
    await settle();
    expect(repo.calls, contains('refresh'));
    expect(socket.reconnects, 1);

    socket.listener!.onConnectError('unauthorized');
    expect(read().connection, ChatConnection.sessionExpired);
    expect(read().canSend, isFalse);
  });

  test('banned members cannot send', () async {
    final notifier = await start();
    socket.listener!.onConnectError('chat_banned');

    expect(read().connection, ChatConnection.banned);
    notifier.sendText('hello');
    expect(read().messages, isEmpty);
  });

  test('loads older pages with the cursor', () async {
    repo.initial = ChatPage(items: [ChatMessage.fromJson(serverMessage('m2'))], hasMore: true, nextCursor: 'm2');
    repo.older = ChatPage(items: [ChatMessage.fromJson(serverMessage('m1', at: DateTime.utc(2026, 11, 30)))]);
    final notifier = await start();

    await notifier.loadOlder();

    expect(repo.calls, contains('older:m2'));
    expect(read().messages.map((m) => m.id), ['m2', 'm1']);
    expect(read().hasMore, isFalse);
  });

  test('typing indicator text', () {
    expect(ChatTypingIndicator.describe(['Daniel']), 'Daniel is typing…');
    expect(ChatTypingIndicator.describe(['Daniel', 'Sam']), 'Daniel and Sam are typing…');
    expect(ChatTypingIndicator.describe(['A', 'B', 'C']), '3 runners are typing…');
  });
}
