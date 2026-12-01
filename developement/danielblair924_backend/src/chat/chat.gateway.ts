import { HttpException, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { DefaultEventsMap, Namespace, Socket } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service.js';
import { checkCorsOrigin } from '../common/config/cors.js';
import {
  authenticateSocketToken,
  extractSocketToken,
  SocketUser,
} from '../common/ws/socket-auth.js';
import { errorMessage } from '../common/errors/error-utils.js';
import { ChatService, isChatAdmin } from './chat.service.js';
import { ChatRateLimiter } from './chat-rate-limiter.js';
import { CHAT_RATE_LIMIT } from './chat.constants.js';
import {
  DeleteMessageDto,
  JoinRoomDto,
  SendMessageDto,
  TypingDto,
} from './dto/chat.dto.js';

interface ChatSocketData {
  user: SocketUser;
  /** Rooms this socket counts toward for the online count. */
  presence: Set<string>;
}

type ChatSocket = Socket<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  ChatSocketData
>;

class ChatEventError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function displayName(user: SocketUser): string {
  return (
    [user.fname, user.lname].filter(Boolean).join(' ').trim() ||
    user.username ||
    'Club Runner'
  );
}

/**
 * Club Chat gateway on the `/chat` namespace (separate from notifications).
 *
 * Client → server: chat:join, chat:leave, chat:send, chat:typing, chat:delete
 * Server → client: chat:message, chat:ack, chat:typing, chat:deleted,
 *                  chat:online_count, chat:error
 */
@WebSocketGateway({
  namespace: '/chat',
  // Must match NotificationsGateway exactly: Nest shares one socket.io server
  // per port+path. A different path would attach a second engine.io server to
  // the same HTTP server and crash on the first websocket upgrade.
  path: '/socket.io',
  cors: { origin: checkCorsOrigin, credentials: true },
})
export class ChatGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer()
  server: Namespace;

  private readonly logger = new Logger(ChatGateway.name);
  private readonly rateLimiter = new ChatRateLimiter(
    CHAT_RATE_LIMIT.max,
    CHAT_RATE_LIMIT.windowMs,
  );
  /** roomId → userId → number of that user's sockets in the room. */
  private readonly presence = new Map<string, Map<string, number>>();

  constructor(
    private readonly chatService: ChatService,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  /** Authenticate during the handshake so unauthenticated sockets never connect. */
  afterInit(server: Namespace) {
    server.use((socket, next) => {
      this.authenticate(socket)
        .then((error) => next(error ?? undefined))
        .catch((err) => next(new Error(errorMessage(err))));
    });
  }

  /** Returns an Error to reject the handshake, or null to accept it. */
  async authenticate(socket: Socket): Promise<Error | null> {
    const user = await authenticateSocketToken(
      extractSocketToken(socket),
      this.jwtService,
      this.prisma,
    );
    if (!user) return new Error('unauthorized');
    if (user.isChatBanned) return new Error('chat_banned');

    (socket as unknown as ChatSocket).data = { user, presence: new Set() };
    return null;
  }

  handleDisconnect(client: ChatSocket) {
    for (const roomId of client.data?.presence ?? []) {
      this.removePresence(roomId, client.data.user.id);
    }
  }

  @SubscribeMessage('chat:join')
  async onJoin(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: unknown,
  ) {
    try {
      const dto = await this.parse(JoinRoomDto, payload);
      const roomId = this.chatService.resolveRoom(dto.roomId);
      await client.join(roomId);

      const watchOnly =
        dto.watch === true && isChatAdmin(client.data.user.role);
      if (!watchOnly && !client.data.presence.has(roomId)) {
        client.data.presence.add(roomId);
        this.addPresence(roomId, client.data.user.id);
      }

      const onlineCount = this.onlineCount(roomId);
      client.emit('chat:online_count', { roomId, count: onlineCount });
      this.broadcastOnlineCount(roomId);
      return { roomId, onlineCount };
    } catch (err) {
      this.emitError(client, 'chat:join', err);
      return null;
    }
  }

  @SubscribeMessage('chat:leave')
  async onLeave(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: unknown,
  ) {
    try {
      const dto = await this.parse(JoinRoomDto, payload);
      const roomId = this.chatService.resolveRoom(dto.roomId);
      await client.leave(roomId);
      if (client.data.presence.delete(roomId)) {
        this.removePresence(roomId, client.data.user.id);
      }
    } catch (err) {
      this.emitError(client, 'chat:leave', err);
    }
  }

  @SubscribeMessage('chat:send')
  async onSend(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: unknown,
  ) {
    const clientTempId =
      typeof (payload as { clientTempId?: unknown })?.clientTempId === 'string'
        ? (payload as { clientTempId: string }).clientTempId
        : undefined;

    try {
      const dto = await this.parse(SendMessageDto, payload);
      const roomId = this.chatService.resolveRoom(dto.roomId);

      if (!client.rooms.has(roomId)) {
        throw new ChatEventError(
          'not_joined',
          'Join the room before sending messages',
        );
      }
      if (!this.rateLimiter.tryConsume(client.data.user.id)) {
        throw new ChatEventError(
          'rate_limited',
          'You are sending messages too quickly. Please wait a moment.',
        );
      }

      const message = await this.chatService.createMessage(
        client.data.user.id,
        {
          roomId,
          content: dto.content,
          imageUrl: dto.imageUrl,
          replyToId: dto.replyToId,
        },
      );

      client.emit('chat:ack', { clientTempId, message });
      client.to(roomId).emit('chat:message', message);
      return { clientTempId, messageId: message.id };
    } catch (err) {
      this.emitError(client, 'chat:send', err, clientTempId);
      return null;
    }
  }

  @SubscribeMessage('chat:typing')
  async onTyping(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: unknown,
  ) {
    try {
      const dto = await this.parse(TypingDto, payload);
      const roomId = this.chatService.resolveRoom(dto.roomId);
      if (!client.rooms.has(roomId)) return;

      client.to(roomId).emit('chat:typing', {
        roomId,
        userId: client.data.user.id,
        name: displayName(client.data.user),
        isTyping: dto.isTyping,
      });
    } catch (err) {
      this.emitError(client, 'chat:typing', err);
    }
  }

  @SubscribeMessage('chat:delete')
  async onDelete(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: unknown,
  ) {
    try {
      const dto = await this.parse(DeleteMessageDto, payload);
      const result = await this.chatService.deleteMessage(dto.messageId, {
        id: client.data.user.id,
        role: client.data.user.role,
      });
      this.broadcastDeleted(result.roomId, result.messageId);
      return result;
    } catch (err) {
      this.emitError(client, 'chat:delete', err);
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Used by the admin REST endpoints
  // ---------------------------------------------------------------------------

  broadcastDeleted(roomId: string, messageId: string) {
    this.server?.to(roomId).emit('chat:deleted', { roomId, messageId });
  }

  /** Disconnect every chat socket of a member (e.g. after a ban). */
  async disconnectUser(userId: string, code: string, message: string) {
    if (!this.server) return;
    const sockets = await this.server.fetchSockets();
    for (const socket of sockets) {
      const data = socket.data as Partial<ChatSocketData>;
      if (data.user?.id === userId) {
        socket.emit('chat:error', { event: 'connection', code, message });
        socket.disconnect(true);
      }
    }
  }

  onlineCount(roomId: string): number {
    return this.presence.get(roomId)?.size ?? 0;
  }

  // ---------------------------------------------------------------------------

  private addPresence(roomId: string, userId: string) {
    const room = this.presence.get(roomId) ?? new Map<string, number>();
    room.set(userId, (room.get(userId) ?? 0) + 1);
    this.presence.set(roomId, room);
  }

  private removePresence(roomId: string, userId: string) {
    const room = this.presence.get(roomId);
    if (!room) return;
    const remaining = (room.get(userId) ?? 1) - 1;
    if (remaining > 0) room.set(userId, remaining);
    else room.delete(userId);
    if (room.size === 0) this.presence.delete(roomId);
    this.broadcastOnlineCount(roomId);
  }

  private broadcastOnlineCount(roomId: string) {
    this.server
      ?.to(roomId)
      .emit('chat:online_count', { roomId, count: this.onlineCount(roomId) });
  }

  private async parse<T extends object>(
    cls: new () => T,
    payload: unknown,
  ): Promise<T> {
    const instance = plainToInstance(
      cls,
      payload && typeof payload === 'object' ? payload : {},
    );
    const errors = await validate(instance, { whitelist: true });
    if (errors.length > 0) {
      const first = Object.values(errors[0].constraints ?? {})[0];
      throw new ChatEventError('invalid_payload', first ?? 'Invalid message');
    }
    return instance;
  }

  private emitError(
    client: Socket,
    event: string,
    err: unknown,
    clientTempId?: string,
  ) {
    let code = 'server_error';
    let message = 'Something went wrong. Please try again.';

    if (err instanceof ChatEventError) {
      code = err.code;
      message = err.message;
    } else if (err instanceof HttpException) {
      const status = err.getStatus();
      code =
        status === 403
          ? 'forbidden'
          : status === 404
            ? 'not_found'
            : 'invalid_request';
      message = err.message;
    } else {
      this.logger.error(`Unhandled ${event} error: ${errorMessage(err)}`);
    }

    client.emit('chat:error', { event, code, message, clientTempId });
  }
}
