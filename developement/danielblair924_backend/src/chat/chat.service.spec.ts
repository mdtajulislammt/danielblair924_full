import { jest } from '@jest/globals';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ChatService } from './chat.service.js';

const author = {
  id: 'user-1',
  fname: 'Daniel',
  lname: 'Blair',
  username: 'daniel',
  avatarUrl: null,
  role: 'MEMBER',
  _count: { badges: 3 },
};

function row(
  id: string,
  createdAt: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    roomId: 'club-general',
    userId: author.id,
    content: `Message ${id}`,
    imageUrl: null,
    type: 'TEXT',
    replyToId: null,
    isDeleted: false,
    deletedAt: null,
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
    user: author,
    replyTo: null,
    ...overrides,
  };
}

describe('ChatService', () => {
  let prisma: any;
  let service: ChatService;

  beforeEach(() => {
    prisma = {
      user: { findUnique: jest.fn(), update: jest.fn() },
      chatMessage: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      chatReport: { create: jest.fn() },
    };
    prisma.user.findUnique.mockResolvedValue({
      isChatBanned: false,
      status: 'ACTIVE',
    });
    service = new ChatService(prisma);
  });

  describe('listMessages (cursor pagination)', () => {
    it('returns the newest page with a cursor when more messages exist', async () => {
      prisma.chatMessage.findMany.mockResolvedValue([
        row('m3', '2026-12-01T10:03:00Z'),
        row('m2', '2026-12-01T10:02:00Z'),
        row('m1', '2026-12-01T10:01:00Z'),
      ]);

      const page = await service.listMessages({ limit: 2 });

      expect(prisma.chatMessage.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { roomId: 'club-general' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 3,
        }),
      );
      expect(page.items.map((m) => m.id)).toEqual(['m3', 'm2']);
      expect(page.hasMore).toBe(true);
      expect(page.nextCursor).toBe('m2');
      expect(page.items[0].user).toEqual(
        expect.objectContaining({
          name: 'Daniel Blair',
          memberLabel: 'Club Runner',
          badgeCount: 3,
        }),
      );
    });

    it('fetches messages older than the cursor without gaps on equal timestamps', async () => {
      const anchorTime = new Date('2026-12-01T10:02:00Z');
      prisma.chatMessage.findUnique.mockResolvedValue({
        id: 'm2',
        createdAt: anchorTime,
      });
      prisma.chatMessage.findMany.mockResolvedValue([
        row('m1', '2026-12-01T10:01:00Z'),
      ]);

      const page = await service.listMessages({ cursor: 'm2', limit: 30 });

      expect(prisma.chatMessage.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            roomId: 'club-general',
            OR: [
              { createdAt: { lt: anchorTime } },
              { createdAt: anchorTime, id: { lt: 'm2' } },
            ],
          },
        }),
      );
      expect(page.hasMore).toBe(false);
      expect(page.nextCursor).toBeNull();
    });

    it('returns missed messages after a reconnect, newest first', async () => {
      const anchorTime = new Date('2026-12-01T10:00:00Z');
      prisma.chatMessage.findUnique.mockResolvedValue({
        id: 'm0',
        createdAt: anchorTime,
      });
      prisma.chatMessage.findMany.mockResolvedValue([
        row('m1', '2026-12-01T10:01:00Z'),
        row('m2', '2026-12-01T10:02:00Z'),
      ]);

      const page = await service.listMessages({ after: 'm0' });

      expect(prisma.chatMessage.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      );
      expect(page.items.map((m) => m.id)).toEqual(['m2', 'm1']);
    });

    it('hides content of deleted messages', async () => {
      prisma.chatMessage.findMany.mockResolvedValue([
        row('m1', '2026-12-01T10:01:00Z', {
          isDeleted: true,
          content: 'secret',
        }),
      ]);

      const page = await service.listMessages({});

      expect(page.items[0]).toEqual(
        expect.objectContaining({ isDeleted: true, content: null }),
      );
    });

    it('rejects unknown rooms', async () => {
      await expect(service.listMessages({ roomId: 'random' })).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('createMessage', () => {
    it('stores a trimmed text message', async () => {
      prisma.chatMessage.create.mockResolvedValue(
        row('m1', '2026-12-01T10:01:00Z'),
      );

      await service.createMessage('user-1', {
        content: '  Morning run done!  ',
      });

      expect(prisma.chatMessage.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            content: 'Morning run done!',
            type: 'TEXT',
            roomId: 'club-general',
          }),
        }),
      );
    });

    it('rejects empty messages', async () => {
      await expect(
        service.createMessage('user-1', { content: '   ' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('only accepts images uploaded through chat', async () => {
      await expect(
        service.createMessage('user-1', {
          imageUrl: 'https://tracker.example/pixel.png',
        }),
      ).rejects.toThrow(BadRequestException);

      prisma.chatMessage.create.mockResolvedValue(
        row('m1', '2026-12-01T10:01:00Z'),
      );
      await service.createMessage('user-1', {
        imageUrl: '/uploads/chat/0f8fad5b-d9cb-469f-a165-70867728950e.png',
      });
      expect(prisma.chatMessage.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ type: 'IMAGE' }),
        }),
      );
    });

    it('blocks banned members', async () => {
      prisma.user.findUnique.mockResolvedValue({
        isChatBanned: true,
        status: 'ACTIVE',
      });
      await expect(
        service.createMessage('user-1', { content: 'hi' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects replies to messages from another room or missing ones', async () => {
      prisma.chatMessage.findUnique.mockResolvedValue(null);
      await expect(
        service.createMessage('user-1', {
          content: 'reply',
          replyToId: '0f8fad5b-d9cb-469f-a165-70867728950e',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('deleteMessage', () => {
    beforeEach(() => {
      prisma.chatMessage.findUnique.mockResolvedValue({
        id: 'm1',
        roomId: 'club-general',
        userId: 'user-1',
        isDeleted: false,
      });
    });

    it('lets the author delete their own message (soft delete)', async () => {
      const result = await service.deleteMessage('m1', {
        id: 'user-1',
        role: 'MEMBER',
      });

      expect(result).toEqual({ messageId: 'm1', roomId: 'club-general' });
      expect(prisma.chatMessage.update).toHaveBeenCalledWith({
        where: { id: 'm1' },
        data: expect.objectContaining({
          isDeleted: true,
          content: null,
          imageUrl: null,
        }),
      });
    });

    it("forbids deleting someone else's message", async () => {
      await expect(
        service.deleteMessage('m1', { id: 'user-2', role: 'MEMBER' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it("lets admins delete anyone's message", async () => {
      await expect(
        service.deleteMessage('m1', { id: 'admin-1', role: 'ADMIN' }),
      ).resolves.toEqual(expect.objectContaining({ messageId: 'm1' }));
    });

    it('404s for unknown messages', async () => {
      prisma.chatMessage.findUnique.mockResolvedValue(null);
      await expect(
        service.deleteMessage('nope', { id: 'user-1', role: 'MEMBER' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('moderation', () => {
    it('cannot ban club admins', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'admin-2',
        role: 'ADMIN',
      });
      await expect(service.setChatBan('admin-2', true)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('bans and unbans members', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-2',
        role: 'MEMBER',
      });
      prisma.user.update.mockResolvedValue({
        id: 'user-2',
        isChatBanned: true,
      });

      await service.setChatBan('user-2', true);

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { isChatBanned: true } }),
      );
    });

    it('treats a duplicate report as already reported', async () => {
      prisma.chatMessage.findUnique.mockResolvedValue({
        id: 'm1',
        userId: 'user-1',
        isDeleted: false,
      });
      prisma.chatReport.create.mockRejectedValue(
        Object.assign(new Error('dup'), { code: 'P2002' }),
      );

      await expect(service.reportMessage('m1', 'user-2')).resolves.toEqual({
        messageId: 'm1',
      });
    });
  });
});
