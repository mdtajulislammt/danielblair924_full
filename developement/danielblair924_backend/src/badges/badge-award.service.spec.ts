import { jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { BadgeAwardService } from './badge-award.service.js';

describe('BadgeAwardService', () => {
  let prisma: any;
  let notifications: any;
  let service: BadgeAwardService;
  let earned: Set<string>;

  beforeAll(() => Logger.overrideLogger(false));

  beforeEach(() => {
    earned = new Set();
    prisma = {
      submission: { findUnique: jest.fn() },
      badge: {
        upsert: jest.fn(async ({ create }: any) => ({
          id: `badge-${create.slug}`,
          isActive: true,
          ...create,
        })),
        update: jest.fn(() => Promise.resolve({})),
      },
      userBadge: {
        findUnique: jest.fn(async ({ where }: any) =>
          earned.has(where.userId_badgeId.badgeId)
            ? { id: 'ub-existing' }
            : null,
        ),
        create: jest.fn(async ({ data }: any) => {
          earned.add(data.badgeId);
          return { id: 'ub-new' };
        }),
      },
    };
    prisma.$transaction = jest.fn((callback: any) => callback(prisma));
    notifications = { notifyUser: jest.fn(() => Promise.resolve()) };
    service = new BadgeAwardService(prisma, notifications);
  });

  const approved = (overrides: Record<string, unknown> = {}) => ({
    userId: 'user-1',
    status: 'APPROVED',
    distanceKm: 10.5,
    challengeId: 'challenge-1',
    user: { totalDistanceKm: 120 },
    ...overrides,
  });

  it('awards every qualifying milestone and notifies the runner', async () => {
    prisma.submission.findUnique.mockResolvedValue(approved());

    const unlocked = await service.onSubmissionApproved('sub-1');

    expect(unlocked.map((b) => b.slug)).toEqual([
      'first-run',
      '5k-finisher',
      '10k-finisher',
      '100k-club',
      'global-explorer',
    ]);
    expect(prisma.badge.update).toHaveBeenCalledTimes(5);
    expect(notifications.notifyUser).toHaveBeenCalledTimes(5);
    expect(notifications.notifyUser).toHaveBeenCalledWith(
      'user-1',
      'BADGE_EARNED',
      expect.any(String),
      expect.stringContaining('10K Finisher'),
      { route: 'achievements', slug: '10k-finisher' },
    );
  });

  it('is idempotent: a second run awards nothing and does not bump earnedCount', async () => {
    prisma.submission.findUnique.mockResolvedValue(approved());
    await service.onSubmissionApproved('sub-1');
    prisma.badge.update.mockClear();
    notifications.notifyUser.mockClear();

    const second = await service.onSubmissionApproved('sub-2');

    expect(second).toEqual([]);
    expect(prisma.badge.update).not.toHaveBeenCalled();
    expect(notifications.notifyUser).not.toHaveBeenCalled();
  });

  it('treats a concurrent duplicate insert (P2002) as already earned', async () => {
    prisma.submission.findUnique.mockResolvedValue(
      approved({
        distanceKm: 1,
        challengeId: null,
        user: { totalDistanceKm: 1 },
      }),
    );
    prisma.userBadge.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint'), { code: 'P2002' }),
    );

    await expect(service.onSubmissionApproved('sub-1')).resolves.toEqual([]);
  });

  it('skips badges an admin has deactivated', async () => {
    prisma.submission.findUnique.mockResolvedValue(
      approved({
        distanceKm: 1,
        challengeId: null,
        user: { totalDistanceKm: 1 },
      }),
    );
    prisma.badge.upsert.mockResolvedValueOnce({
      id: 'badge-first-run',
      slug: 'first-run',
      name: 'First',
      isActive: false,
    });

    await expect(service.onSubmissionApproved('sub-1')).resolves.toEqual([]);
    expect(prisma.userBadge.create).not.toHaveBeenCalled();
  });

  it('does nothing for submissions that are not approved', async () => {
    prisma.submission.findUnique.mockResolvedValue(
      approved({ status: 'PENDING' }),
    );

    await expect(service.onSubmissionApproved('sub-1')).resolves.toEqual([]);
    expect(prisma.badge.upsert).not.toHaveBeenCalled();
  });
});
