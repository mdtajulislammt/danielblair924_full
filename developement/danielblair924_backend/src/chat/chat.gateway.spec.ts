import { jest } from '@jest/globals';
import { ForbiddenException, Logger } from '@nestjs/common';
import { ChatGateway } from './chat.gateway.js';
import { ChatRateLimiter } from './chat-rate-limiter.js';
import { ChatService } from './chat.service.js';

const MEMBER = {
  id: 'user-1',
  role: 'MEMBER',
  fname: 'Daniel',
  lname: 'Blair',
  username: 'daniel',
  avatarUrl: null,
  isChatBanned: false,
};

function makeSocket(user = MEMBER) {
  const toEmit = jest.fn();
  const socket: any = {
    id: `sock-${user.id}`,
    data: { user, presence: new Set<string>() },
    rooms: new Set<string>(),
    handshake: { auth: { token: 'token' }, headers: {} },
    emit: jest.fn(),
    join: jest.fn(async (room: string) => {
      socket.rooms.add(room);
    }),
    leave: jest.fn(async (room: string) => {
      socket.rooms.delete(room);
    }),
    to: jest.fn(() => ({ emit: toEmit })),
  };
  return { socket, toEmit };
}

describe('ChatGateway', () => {
  const savedSecret = process.env.JWT_SECRET;
  let chatService: any;
  let jwtService: any;
  let prisma: any;
  let gateway: ChatGateway;
  let serverEmit: any;

  beforeAll(() => Logger.overrideLogger(false));

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-jwt-secret';
    chatService = {
      resolveRoom: jest.fn((room?: string) =>
        new ChatService({} as any).resolveRoom(room),
      ),
      createMessage: jest.fn(async (_userId: string, input: any) => ({
        id: 'msg-1',
        roomId: 'club-general',
        content: input.content,
      })),
      deleteMessage: jest.fn(async () => ({
        messageId: 'msg-1',
        roomId: 'club-general',
      })),
    };
    jwtService = { verifyAsync: jest.fn() };
    prisma = {
      userSession: { findUnique: jest.fn() },
      user: { findUnique: jest.fn() },
    };
    gateway = new ChatGateway(chatService, jwtService, prisma);
    serverEmit = jest.fn();
    gateway.server = { to: jest.fn(() => ({ emit: serverEmit })) } as any;
  });

  afterEach(() => {
    process.env.JWT_SECRET = savedSecret;
    jest.clearAllMocks();
  });

  describe('handshake authentication', () => {
    it('rejects sockets without a token', async () => {
      const { socket } = makeSocket();
      socket.handshake.auth = {};
      await expect(gateway.authenticate(socket)).resolves.toEqual(
        new Error('unauthorized'),
      );
    });

    it('rejects invalid tokens', async () => {
      const { socket } = makeSocket();
      jwtService.verifyAsync.mockRejectedValue(new Error('jwt malformed'));
      await expect(gateway.authenticate(socket)).resolves.toEqual(
        new Error('unauthorized'),
      );
    });

    it('rejects refresh tokens', async () => {
      const { socket } = makeSocket();
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        type: 'refresh',
      });
      await expect(gateway.authenticate(socket)).resolves.toEqual(
        new Error('unauthorized'),
      );
    });

    it('rejects members banned from chat', async () => {
      const { socket } = makeSocket();
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        type: 'access',
      });
      prisma.user.findUnique.mockResolvedValue({
        ...MEMBER,
        status: 'ACTIVE',
        isChatBanned: true,
      });
      await expect(gateway.authenticate(socket)).resolves.toEqual(
        new Error('chat_banned'),
      );
    });

    it('accepts a valid access token, verifying with JWT_SECRET', async () => {
      const { socket } = makeSocket();
      socket.data = undefined;
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        type: 'access',
      });
      prisma.user.findUnique.mockResolvedValue({ ...MEMBER, status: 'ACTIVE' });

      await expect(gateway.authenticate(socket)).resolves.toBeNull();
      expect(jwtService.verifyAsync).toHaveBeenCalledWith('token', {
        secret: 'test-jwt-secret',
      });
      expect(socket.data.user.id).toBe('user-1');
    });

    it('rejects everything when JWT_SECRET is not configured (no fallback)', async () => {
      delete process.env.JWT_SECRET;
      const { socket } = makeSocket();
      await expect(gateway.authenticate(socket)).resolves.toEqual(
        new Error('unauthorized'),
      );
      expect(jwtService.verifyAsync).not.toHaveBeenCalled();
    });
  });

  describe('join and presence', () => {
    it('joins the default room and broadcasts the online count', async () => {
      const { socket } = makeSocket();

      const result = await gateway.onJoin(socket, {});

      expect(socket.join).toHaveBeenCalledWith('club-general');
      expect(result).toEqual({ roomId: 'club-general', onlineCount: 1 });
      expect(serverEmit).toHaveBeenCalledWith('chat:online_count', {
        roomId: 'club-general',
        count: 1,
      });
    });

    it('counts a user once across several devices and updates on disconnect', async () => {
      const a = makeSocket().socket;
      const b = makeSocket().socket;
      await gateway.onJoin(a, {});
      await gateway.onJoin(b, {});
      expect(gateway.onlineCount('club-general')).toBe(1);

      gateway.handleDisconnect(a);
      expect(gateway.onlineCount('club-general')).toBe(1);
      gateway.handleDisconnect(b);
      expect(gateway.onlineCount('club-general')).toBe(0);
    });

    it('lets admins watch without counting as online', async () => {
      const { socket } = makeSocket({
        ...MEMBER,
        id: 'admin-1',
        role: 'ADMIN',
      });
      await gateway.onJoin(socket, { watch: true });
      expect(gateway.onlineCount('club-general')).toBe(0);
    });
  });

  describe('chat:send', () => {
    it('acks the sender and broadcasts to the rest of the room', async () => {
      const { socket, toEmit } = makeSocket();
      await gateway.onJoin(socket, {});

      await gateway.onSend(socket, {
        content: 'Who is running Saturday?',
        clientTempId: 'tmp-1',
      });

      expect(chatService.createMessage).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({
          roomId: 'club-general',
          content: 'Who is running Saturday?',
        }),
      );
      expect(socket.emit).toHaveBeenCalledWith('chat:ack', {
        clientTempId: 'tmp-1',
        message: expect.objectContaining({ id: 'msg-1' }),
      });
      expect(socket.to).toHaveBeenCalledWith('club-general');
      expect(toEmit).toHaveBeenCalledWith(
        'chat:message',
        expect.objectContaining({ id: 'msg-1' }),
      );
    });

    it('requires joining the room first', async () => {
      const { socket } = makeSocket();
      await gateway.onSend(socket, { content: 'hi', clientTempId: 'tmp-1' });

      expect(chatService.createMessage).not.toHaveBeenCalled();
      expect(socket.emit).toHaveBeenCalledWith(
        'chat:error',
        expect.objectContaining({
          code: 'not_joined',
          clientTempId: 'tmp-1',
        }),
      );
    });

    it('rejects messages over 2000 characters', async () => {
      const { socket } = makeSocket();
      await gateway.onJoin(socket, {});
      await gateway.onSend(socket, {
        content: 'x'.repeat(2001),
        clientTempId: 'tmp-1',
      });

      expect(chatService.createMessage).not.toHaveBeenCalled();
      expect(socket.emit).toHaveBeenCalledWith(
        'chat:error',
        expect.objectContaining({ code: 'invalid_payload' }),
      );
    });

    it('rate limits to 5 messages per 5 seconds', async () => {
      const { socket } = makeSocket();
      await gateway.onJoin(socket, {});

      for (let i = 0; i < 6; i++) {
        await gateway.onSend(socket, {
          content: `msg ${i}`,
          clientTempId: `tmp-${i}`,
        });
      }

      expect(chatService.createMessage).toHaveBeenCalledTimes(5);
      expect(socket.emit).toHaveBeenCalledWith(
        'chat:error',
        expect.objectContaining({
          code: 'rate_limited',
          clientTempId: 'tmp-5',
        }),
      );
    });

    it('reports service errors (e.g. banned) as chat:error', async () => {
      const { socket } = makeSocket();
      await gateway.onJoin(socket, {});
      chatService.createMessage.mockRejectedValue(
        new ForbiddenException('You have been removed from Club Chat'),
      );

      await gateway.onSend(socket, { content: 'hi', clientTempId: 'tmp-1' });

      expect(socket.emit).toHaveBeenCalledWith(
        'chat:error',
        expect.objectContaining({
          code: 'forbidden',
          message: 'You have been removed from Club Chat',
        }),
      );
    });
  });

  describe('chat:delete', () => {
    it('broadcasts the deletion to the room', async () => {
      const { socket } = makeSocket();
      await gateway.onDelete(socket, {
        messageId: '0f8fad5b-d9cb-469f-a165-70867728950e',
      });

      expect(chatService.deleteMessage).toHaveBeenCalledWith(
        '0f8fad5b-d9cb-469f-a165-70867728950e',
        {
          id: 'user-1',
          role: 'MEMBER',
        },
      );
      expect(serverEmit).toHaveBeenCalledWith('chat:deleted', {
        roomId: 'club-general',
        messageId: 'msg-1',
      });
    });

    it("emits chat:error when deleting someone else's message", async () => {
      const { socket } = makeSocket();
      chatService.deleteMessage.mockRejectedValue(
        new ForbiddenException('You can only delete your own messages'),
      );

      await gateway.onDelete(socket, {
        messageId: '0f8fad5b-d9cb-469f-a165-70867728950e',
      });

      expect(serverEmit).not.toHaveBeenCalledWith(
        'chat:deleted',
        expect.anything(),
      );
      expect(socket.emit).toHaveBeenCalledWith(
        'chat:error',
        expect.objectContaining({ code: 'forbidden' }),
      );
    });
  });

  it('typing indicators go to everyone else in the room', async () => {
    const { socket, toEmit } = makeSocket();
    await gateway.onJoin(socket, {});
    await gateway.onTyping(socket, { isTyping: true });

    expect(toEmit).toHaveBeenCalledWith('chat:typing', {
      roomId: 'club-general',
      userId: 'user-1',
      name: 'Daniel Blair',
      isTyping: true,
    });
  });
});

describe('ChatRateLimiter', () => {
  it('frees up capacity after the window passes', () => {
    const limiter = new ChatRateLimiter(2, 1000);
    expect(limiter.tryConsume('u', 0)).toBe(true);
    expect(limiter.tryConsume('u', 10)).toBe(true);
    expect(limiter.tryConsume('u', 20)).toBe(false);
    expect(limiter.tryConsume('u', 1001)).toBe(true);
  });
});
