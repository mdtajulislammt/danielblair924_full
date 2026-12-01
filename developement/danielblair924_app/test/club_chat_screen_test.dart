import 'package:first_mile_club/features/auth/models/auth_model.dart';
import 'package:first_mile_club/features/auth/providers/auth_provider.dart';
import 'package:first_mile_club/features/chat/chat.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

import 'chat_provider_test.dart' show FakeRepo, FakeSocket, serverMessage;

void main() {
  Future<FakeSocket> pumpChat(WidgetTester tester, FakeRepo repo) async {
    final socket = FakeSocket();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          chatRepositoryProvider.overrideWithValue(repo),
          chatSocketServiceProvider.overrideWithValue(socket),
          currentUserProvider.overrideWithValue(
            const UserModel(id: 'me-1', email: 'me@example.test', fname: 'Daniel'),
          ),
        ],
        child: ScreenUtilInit(
          designSize: const Size(390, 844),
          builder: (_, _) => const MaterialApp(home: ClubChatScreen()),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
    return socket;
  }

  testWidgets('shows the empty state and a connecting banner', (tester) async {
    await pumpChat(tester, FakeRepo());

    expect(find.text('Start the conversation'), findsOneWidget);
    expect(find.text('Connecting to Club Chat…'), findsOneWidget);
  });

  testWidgets('renders messages, author badge, typing and online count', (tester) async {
    final repo = FakeRepo()
      ..initial = ChatPage(items: [
        ChatMessage.fromJson(serverMessage('m2', userId: 'me-1', name: 'Daniel', content: 'See you at parkrun')),
        ChatMessage.fromJson(serverMessage('m1', content: 'Who is running Saturday?')),
      ]);
    final socket = await pumpChat(tester, repo);

    socket.simulateConnect();
    socket.listener!.onOnlineCount(4);
    socket.listener!.onTyping('other-1', 'Sam Runner', true);
    await tester.pump();

    expect(find.text('Who is running Saturday?'), findsOneWidget);
    expect(find.text('See you at parkrun'), findsOneWidget);
    expect(find.text('Sam Runner'), findsOneWidget);
    expect(find.text('Club Runner · 2 🏅'), findsOneWidget);
    expect(find.text('4 online'), findsOneWidget);
    expect(find.text('Sam Runner is typing…'), findsOneWidget);
    expect(find.text('Connecting to Club Chat…'), findsNothing);

    // Clear the typing-expiry timer before the test ends.
    socket.listener!.onTyping('other-1', 'Sam Runner', false);
    await tester.pump();
  });
}
