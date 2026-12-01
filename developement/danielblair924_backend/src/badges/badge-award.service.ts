import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  errorMessage,
  isUniqueViolation,
} from '../common/errors/error-utils.js';

export interface UnlockedBadge {
  name: string;
  slug: string;
}

interface MilestoneBadge {
  slug: string;
  name: string;
  description: string;
}

/**
 * Milestone badge engine shared by every path that credits a verified run
 * (manual admin approval and Strava auto-sync).
 *
 * Awarding is idempotent: `UserBadge` has a unique (userId, badgeId) constraint
 * and a duplicate insert is treated as "already earned", so concurrent calls for
 * the same runner can never award a badge twice or double-count `earnedCount`.
 *
 * Badges are never revoked here. If a Strava activity is later deleted, the
 * distance is reversed but badges already earned are kept.
 */
@Injectable()
export class BadgeAwardService {
  private readonly logger = new Logger(BadgeAwardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Run after a submission has been APPROVED and its distance credited
   * (call it after the crediting transaction has committed).
   * Awards any newly unlocked milestone badges and notifies the runner.
   */
  async onSubmissionApproved(submissionId: string): Promise<UnlockedBadge[]> {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      select: {
        userId: true,
        status: true,
        distanceKm: true,
        challengeId: true,
        user: { select: { totalDistanceKm: true } },
      },
    });

    if (!submission || submission.status !== 'APPROVED') {
      return [];
    }

    const unlocked = await this.awardMilestoneBadges(submission.userId, {
      runDistanceKm: submission.distanceKm,
      totalDistanceKm: submission.user.totalDistanceKm,
      contributedToChallenge: Boolean(submission.challengeId),
    });

    for (const badge of unlocked) {
      void this.notifications
        .notifyUser(
          submission.userId,
          'BADGE_EARNED',
          'New badge unlocked 🏅',
          `Congratulations! You earned the "${badge.name}" badge.`,
          { route: 'achievements', slug: badge.slug },
        )
        .catch((err) =>
          this.logger.error(
            `Failed to send BADGE_EARNED notification: ${errorMessage(err)}`,
          ),
        );
    }

    return unlocked;
  }

  /**
   * Evaluates milestone rules and awards each qualifying badge the runner
   * does not already hold. Badges an admin has deactivated are skipped.
   */
  async awardMilestoneBadges(
    userId: string,
    stats: {
      runDistanceKm: number;
      totalDistanceKm: number;
      contributedToChallenge: boolean;
    },
  ): Promise<UnlockedBadge[]> {
    const unlocked: UnlockedBadge[] = [];

    for (const candidate of this.qualifyingMilestones(stats)) {
      try {
        const badge = await this.prisma.badge.upsert({
          where: { slug: candidate.slug },
          update: {},
          create: {
            slug: candidate.slug,
            name: candidate.name,
            description: candidate.description,
            iconUrl: `/badges/${candidate.slug}.png`,
            tagType: 'SPECIAL',
            isActive: true,
          },
        });

        if (!badge.isActive) continue;

        const awarded = await this.prisma.$transaction(async (tx) => {
          const existing = await tx.userBadge.findUnique({
            where: { userId_badgeId: { userId, badgeId: badge.id } },
            select: { id: true },
          });
          if (existing) return false;

          await tx.userBadge.create({ data: { userId, badgeId: badge.id } });
          await tx.badge.update({
            where: { id: badge.id },
            data: { earnedCount: { increment: 1 } },
          });
          return true;
        });

        if (awarded) {
          unlocked.push({ name: badge.name, slug: badge.slug });
        }
      } catch (err) {
        // P2002 = unique violation: a concurrent call already awarded it.
        if (!isUniqueViolation(err)) {
          this.logger.error(
            `Failed to award badge "${candidate.slug}" to ${userId}: ${errorMessage(err)}`,
          );
        }
      }
    }

    return unlocked;
  }

  private qualifyingMilestones(stats: {
    runDistanceKm: number;
    totalDistanceKm: number;
    contributedToChallenge: boolean;
  }): MilestoneBadge[] {
    const list: MilestoneBadge[] = [
      {
        slug: 'first-run',
        name: 'First Mile Finisher',
        description: 'Completed their very first verified run submission.',
      },
    ];

    if (stats.runDistanceKm >= 5) {
      list.push({
        slug: '5k-finisher',
        name: '5K Finisher',
        description: 'Completed a 5 km verified run.',
      });
    }
    if (stats.runDistanceKm >= 10) {
      list.push({
        slug: '10k-finisher',
        name: '10K Finisher',
        description: 'Completed a 10 km verified run.',
      });
    }
    if (stats.runDistanceKm >= 21) {
      list.push({
        slug: 'half-marathon',
        name: 'Half Marathoner',
        description: 'Conquered 21.1 km in a single run.',
      });
    }
    if (stats.totalDistanceKm >= 100) {
      list.push({
        slug: '100k-club',
        name: 'Century Club (100K)',
        description: 'Accumulated over 100 km in lifetime runs.',
      });
    }
    if (stats.contributedToChallenge) {
      list.push({
        slug: 'global-explorer',
        name: 'Global Explorer',
        description:
          'Contributed kilometers to the Run Around the World challenge.',
      });
    }

    return list;
  }
}
