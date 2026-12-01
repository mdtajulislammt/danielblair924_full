import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { isUniqueViolation } from '../common/errors/error-utils.js';
import {
  CHAT_HISTORY_DEFAULT_LIMIT,
  CHAT_IMAGE_URL_PATTERN,
  CHAT_MISSED_MAX,
  CHAT_ROOMS,
  DEFAULT_CHAT_ROOM,
} from './chat.constants.js';

const AUTHOR_SELECT = {
  id: true,
  fname: true,
  lname: true,
  username: true,
  avatarUrl: true,
  role: true,
  _count: { select: { badges: true } },
} satisfies Prisma.UserSelect;

const MESSAGE_INCLUDE = {
  user: { select: AUTHOR_SELECT },
  replyTo: {
    select: {
      id: true,
      content: true,
      imageUrl: true,
      isDeleted: true,
      user: { select: { id: true, fname: true, lname: true, username: true } },
    },
  },
} satisfies Prisma.ChatMessageInclude;

type MessageWithRelations = Prisma.ChatMessageGetPayload<{
  include: typeof MESSAGE_INCLUDE;
}>;

export interface ChatAuthorView {
  id: string;
  name: string;
  avatarUrl: string | null;
  role: string;
  /** Membership label shown next to the name, e.g. "Club Admin". */
  memberLabel: string;
  badgeCount: number;
}

export interface ChatMessageView {
  id: string;
  roomId: string;
  type: string;
  content: string | null;
  imageUrl: string | null;
  isDeleted: boolean;
  createdAt: Date;
  user: ChatAuthorView;
  replyTo: {
    id: string;
    content: string | null;
    hasImage: boolean;
    isDeleted: boolean;
    userName: string;
  } | null;
}

export interface ChatPage {
  items: ChatMessageView[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface ChatActor {
  id: string;
  role: string;
}

export const isChatAdmin = (role: string) =>
  role === 'ADMIN' || role === 'SUPERADMIN';

function displayName(user: {
  fname: string | null;
  lname: string | null;
  username: string | null;
}): string {
  return (
    [user.fname, user.lname].filter(Boolean).join(' ').trim() ||
    user.username ||
    'Club Runner'
  );
}

function memberLabel(role: string): string {
  if (role === 'SUPERADMIN') return 'Club Founder';
  if (role === 'ADMIN') return 'Club Admin';
  return 'Club Runner';
}

@Injectable()
export class ChatService {
  constructor(private readonly prisma: PrismaService) {}

  resolveRoom(roomId?: string): string {
    const room = roomId?.trim() || DEFAULT_CHAT_ROOM;
    if (!CHAT_ROOMS.includes(room)) {
      throw new BadRequestException(`Unknown chat room "${room}"`);
    }
    return room;
  }

  toView(message: MessageWithRelations): ChatMessageView {
    return {
      id: message.id,
      roomId: message.roomId,
      type: message.type,
      content: message.isDeleted ? null : message.content,
      imageUrl: message.isDeleted ? null : message.imageUrl,
      isDeleted: message.isDeleted,
      createdAt: message.createdAt,
      user: {
        id: message.user.id,
        name: displayName(message.user),
        avatarUrl: message.user.avatarUrl,
        role: message.user.role,
        memberLabel: memberLabel(message.user.role),
        badgeCount: message.user._count.badges,
      },
      replyTo: message.replyTo
        ? {
            id: message.replyTo.id,
            content: message.replyTo.isDeleted
              ? null
              : (message.replyTo.content?.slice(0, 140) ?? null),
            hasImage: !message.replyTo.isDeleted && !!message.replyTo.imageUrl,
            isDeleted: message.replyTo.isDeleted,
            userName: displayName(message.replyTo.user),
          }
        : null,
    };
  }

  /** Throws 403 if the member is banned from chat. */
  async assertCanChat(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isChatBanned: true, status: true },
    });
    if (!user || user.status === 'SUSPENDED') {
      throw new ForbiddenException('Your account cannot use Club Chat');
    }
    if (user.isChatBanned) {
      throw new ForbiddenException('You have been removed from Club Chat');
    }
  }

  async createMessage(
    userId: string,
    input: {
      roomId?: string;
      content?: string;
      imageUrl?: string;
      replyToId?: string;
    },
  ): Promise<ChatMessageView> {
    const roomId = this.resolveRoom(input.roomId);
    const content = input.content?.trim() || null;
    const imageUrl = input.imageUrl?.trim() || null;

    if (!content && !imageUrl) {
      throw new BadRequestException('Message cannot be empty');
    }
    if (imageUrl && !CHAT_IMAGE_URL_PATTERN.test(imageUrl)) {
      throw new BadRequestException(
        'Images must be uploaded through Club Chat',
      );
    }

    await this.assertCanChat(userId);

    if (input.replyToId) {
      const parent = await this.prisma.chatMessage.findUnique({
        where: { id: input.replyToId },
        select: { roomId: true },
      });
      if (!parent || parent.roomId !== roomId) {
        throw new BadRequestException(
          'The message you replied to no longer exists',
        );
      }
    }

    const message = await this.prisma.chatMessage.create({
      data: {
        roomId,
        userId,
        content,
        imageUrl,
        type: imageUrl ? 'IMAGE' : 'TEXT',
        replyToId: input.replyToId ?? null,
      },
      include: MESSAGE_INCLUDE,
    });

    return this.toView(message);
  }

  /**
   * Room history, newest first.
   * - `cursor`: messages older than that message (infinite scroll up).
   * - `after`: messages newer than that message (catch-up after reconnect).
   */
  async listMessages(query: {
    roomId?: string;
    cursor?: string;
    after?: string;
    limit?: number;
  }): Promise<ChatPage> {
    const roomId = this.resolveRoom(query.roomId);

    if (query.after) {
      const anchor = await this.findAnchor(query.after);
      if (!anchor) {
        // Unknown anchor (e.g. deleted): fall back to the latest page.
        return this.listMessages({ roomId, limit: query.limit });
      }
      const newer = await this.prisma.chatMessage.findMany({
        where: {
          roomId,
          OR: [
            { createdAt: { gt: anchor.createdAt } },
            { createdAt: anchor.createdAt, id: { gt: anchor.id } },
          ],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: CHAT_MISSED_MAX + 1,
        include: MESSAGE_INCLUDE,
      });
      const hasMore = newer.length > CHAT_MISSED_MAX;
      return {
        items: newer
          .slice(0, CHAT_MISSED_MAX)
          .reverse()
          .map((m) => this.toView(m)),
        nextCursor: null,
        hasMore,
      };
    }

    const limit = query.limit ?? CHAT_HISTORY_DEFAULT_LIMIT;
    const where: Prisma.ChatMessageWhereInput = { roomId };

    if (query.cursor) {
      const anchor = await this.findAnchor(query.cursor);
      if (anchor) {
        where.OR = [
          { createdAt: { lt: anchor.createdAt } },
          { createdAt: anchor.createdAt, id: { lt: anchor.id } },
        ];
      }
    }

    const rows = await this.prisma.chatMessage.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: MESSAGE_INCLUDE,
    });

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    return {
      items: page.map((m) => this.toView(m)),
      nextCursor: hasMore ? page[page.length - 1].id : null,
      hasMore,
    };
  }

  /** Soft-delete: own message, or any message for admins. */
  async deleteMessage(messageId: string, actor: ChatActor) {
    const message = await this.prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: { id: true, roomId: true, userId: true, isDeleted: true },
    });
    if (!message) {
      throw new NotFoundException('Message not found');
    }
    if (message.userId !== actor.id && !isChatAdmin(actor.role)) {
      throw new ForbiddenException('You can only delete your own messages');
    }

    if (!message.isDeleted) {
      await this.prisma.chatMessage.update({
        where: { id: messageId },
        data: {
          isDeleted: true,
          deletedAt: new Date(),
          content: null,
          imageUrl: null,
        },
      });
    }

    return { messageId: message.id, roomId: message.roomId };
  }

  async reportMessage(messageId: string, reporterId: string, reason?: string) {
    const message = await this.prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: { id: true, userId: true, isDeleted: true },
    });
    if (!message || message.isDeleted) {
      throw new NotFoundException('Message not found');
    }
    if (message.userId === reporterId) {
      throw new BadRequestException('You cannot report your own message');
    }

    try {
      await this.prisma.chatReport.create({
        data: { messageId, reporterId, reason: reason || null },
      });
    } catch (err) {
      // Reporting the same message twice is fine: keep the first report.
      if (!isUniqueViolation(err)) throw err;
    }

    return { messageId };
  }

  async setChatBan(targetUserId: string, banned: boolean) {
    const user = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, role: true },
    });
    if (!user) {
      throw new NotFoundException('Member not found');
    }
    if (banned && isChatAdmin(user.role)) {
      throw new ForbiddenException('Club admins cannot be removed from chat');
    }

    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data: { isChatBanned: banned },
      select: { id: true, isChatBanned: true },
    });
    return updated;
  }

  /** Moderation feed for the admin dashboard, newest first. */
  async adminListMessages(query: {
    roomId?: string;
    search?: string;
    reportedOnly?: boolean;
    cursor?: string;
    limit?: number;
  }) {
    const roomId = this.resolveRoom(query.roomId);
    const limit = query.limit ?? CHAT_HISTORY_DEFAULT_LIMIT;
    const and: Prisma.ChatMessageWhereInput[] = [{ roomId }];

    if (query.search) {
      and.push({
        OR: [
          { content: { contains: query.search, mode: 'insensitive' } },
          { user: { fname: { contains: query.search, mode: 'insensitive' } } },
          { user: { lname: { contains: query.search, mode: 'insensitive' } } },
          {
            user: { username: { contains: query.search, mode: 'insensitive' } },
          },
          { user: { email: { contains: query.search, mode: 'insensitive' } } },
        ],
      });
    }
    if (query.reportedOnly) {
      and.push({ reports: { some: {} } });
    }
    if (query.cursor) {
      const anchor = await this.findAnchor(query.cursor);
      if (anchor) {
        and.push({
          OR: [
            { createdAt: { lt: anchor.createdAt } },
            { createdAt: anchor.createdAt, id: { lt: anchor.id } },
          ],
        });
      }
    }

    const rows = await this.prisma.chatMessage.findMany({
      where: { AND: and },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: {
        ...MESSAGE_INCLUDE,
        user: {
          select: { ...AUTHOR_SELECT, email: true, isChatBanned: true },
        },
        _count: { select: { reports: true } },
      },
    });

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    return {
      items: page.map((row) => ({
        ...this.toView(row),
        reportCount: row._count.reports,
        author: {
          email: row.user.email,
          isChatBanned: row.user.isChatBanned,
        },
      })),
      nextCursor: hasMore ? page[page.length - 1].id : null,
      hasMore,
    };
  }

  private findAnchor(messageId: string) {
    return this.prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: { id: true, createdAt: true },
    });
  }
}
