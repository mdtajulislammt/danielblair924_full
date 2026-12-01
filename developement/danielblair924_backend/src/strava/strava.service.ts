import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { BadgeAwardService } from '../badges/badge-award.service.js';
import {
  loadStravaConfig,
  missingStravaEnv,
  StravaConfig,
} from './strava.config.js';
import { createOAuthState, verifyOAuthState } from './strava-oauth-state.js';
import { Prisma } from '../generated/prisma/client.js';
import type { ActivityType } from '../generated/prisma/client.js';
import {
  errorMessage,
  isUniqueViolation,
} from '../common/errors/error-utils.js';

const STRAVA_API = 'https://www.strava.com/api/v3';
const STRAVA_OAUTH = 'https://www.strava.com/oauth';

/** Activities shorter than this are treated as accidental recordings. */
const MIN_DISTANCE_KM = 0.05;

const RUN_WALK_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun', 'Walk']);

export interface StravaTokenResponse {
  token_type: string;
  expires_at: number;
  expires_in: number;
  refresh_token: string;
  access_token: string;
  athlete?: {
    id: number;
    username?: string;
    firstname?: string;
    lastname?: string;
  };
}

export interface StravaActivity {
  id: number;
  name: string;
  distance: number; // meters
  moving_time: number; // seconds
  elapsed_time: number;
  type: string; // "Run", "Walk", ...
  sport_type?: string;
  start_date: string;
  private?: boolean;
  /** 'everyone' | 'followers_only' | 'only_me' */
  visibility?: string;
  map?: {
    summary_polyline?: string;
  };
}

export interface StravaWebhookEvent {
  /** 'activity' | 'athlete' */
  object_type: string;
  object_id: number | string;
  /** 'create' | 'update' | 'delete' */
  aspect_type: string;
  owner_id: number | string;
  subscription_id?: number;
  event_time?: number;
  updates?: Record<string, string>;
}

export type WebhookResult =
  | { status: 'synced'; submissionId: string; distanceKm: number }
  | { status: 'updated'; submissionId: string; distanceDeltaKm: number }
  | { status: 'removed'; submissionId: string; distanceKm: number }
  | { status: 'disconnected'; userId: string }
  | { status: 'already_processed'; submissionId: string }
  | { status: 'ignored'; reason: string }
  | { status: 'error'; reason: string };

/** Error from a Strava API call, carrying the HTTP status (429 = rate limited). */
export class StravaApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'StravaApiError';
  }
}

interface StravaSubmissionRef {
  id: string;
  userId: string;
  challengeId: string | null;
  distanceKm: number;
  status: string;
}

@Injectable()
export class StravaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StravaService.name);
  private readonly config: StravaConfig | null = loadStravaConfig();

  /** Backoff for webhook events that hit Strava's rate limit (15-minute windows). */
  static readonly RETRY_DELAYS_MS = [60_000, 15 * 60_000, 30 * 60_000];
  private readonly retryTimers = new Set<NodeJS.Timeout>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly badgeAward: BadgeAwardService,
  ) {}

  onModuleInit() {
    if (!this.config) {
      this.logger.warn(
        `Strava integration is DISABLED: missing env ${missingStravaEnv().join(', ')}. ` +
          'Strava endpoints will answer 503 until these are set.',
      );
    }
  }

  onModuleDestroy() {
    for (const timer of this.retryTimers) clearTimeout(timer);
    this.retryTimers.clear();
  }

  get isEnabled(): boolean {
    return this.config !== null;
  }

  private requireConfig(): StravaConfig {
    if (!this.config) {
      throw new ServiceUnavailableException(
        'Strava integration is not configured on this server',
      );
    }
    return this.config;
  }

  // ---------------------------------------------------------------------------
  // OAUTH CONNECT FLOW
  // ---------------------------------------------------------------------------

  /** Strava authorize URL; `state` is signed so the callback can trust the userId. */
  getAuthorizeUrl(userId: string): { url: string } {
    const config = this.requireConfig();
    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: 'code',
      approval_prompt: 'auto',
      scope: 'read,activity:read_all',
      state: createOAuthState(userId),
    });
    return { url: `${STRAVA_OAUTH}/authorize?${params.toString()}` };
  }

  /** userId from a signed OAuth state, or null if forged/expired. */
  resolveOAuthState(state: string | undefined): string | null {
    return verifyOAuthState(state);
  }

  /** App deep link the OAuth callback sends the runner back to. */
  buildAppDeepLink(params: Record<string, string>): string {
    const scheme =
      this.config?.deepLinkScheme ||
      process.env.APP_DEEP_LINK_SCHEME ||
      'firstmileclub';
    return `${scheme}://strava-connected?${new URLSearchParams(params).toString()}`;
  }

  /** Exchange an authorization code for tokens and link the athlete to the user. */
  async exchangeToken(userId: string, code: string) {
    const config = this.requireConfig();

    let data: StravaTokenResponse;
    try {
      const response = await fetch(`${STRAVA_OAUTH}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          code,
          grant_type: 'authorization_code',
        }),
      });

      if (!response.ok) {
        this.logger.error(
          `Strava token exchange failed with HTTP ${response.status}`,
        );
        throw new BadRequestException(
          'Failed to exchange Strava authorization code',
        );
      }
      data = (await response.json()) as StravaTokenResponse;
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error(`Error exchanging Strava token: ${errorMessage(err)}`);
      throw new BadRequestException('Error linking Strava account');
    }

    const athleteId = data.athlete?.id?.toString();
    if (!athleteId) {
      throw new BadRequestException('Strava did not return an athlete profile');
    }

    const linkedElsewhere = await this.prisma.user.findUnique({
      where: { stravaAthleteId: athleteId },
      select: { id: true },
    });
    if (linkedElsewhere && linkedElsewhere.id !== userId) {
      throw new ConflictException(
        'This Strava account is already linked to another First Mile Club member',
      );
    }

    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data: {
        stravaAthleteId: athleteId,
        stravaAccessToken: data.access_token,
        stravaRefreshToken: data.refresh_token,
        stravaTokenExpiresAt: new Date(data.expires_at * 1000),
        isStravaConnected: true,
      },
      select: {
        id: true,
        email: true,
        username: true,
        stravaAthleteId: true,
        isStravaConnected: true,
      },
    });

    return {
      status: 'success' as const,
      message: 'Strava account linked successfully',
      data: updatedUser,
    };
  }

  /** Valid access token, refreshed first if it expires within 5 minutes. */
  async getValidAccessToken(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        stravaAccessToken: true,
        stravaRefreshToken: true,
        stravaTokenExpiresAt: true,
      },
    });

    if (!user || !user.stravaAccessToken || !user.stravaRefreshToken) {
      throw new BadRequestException('Strava is not connected for this user');
    }

    const expiresInMs = user.stravaTokenExpiresAt
      ? user.stravaTokenExpiresAt.getTime() - Date.now()
      : 0;
    if (expiresInMs < 5 * 60_000) {
      return this.refreshAccessToken(userId, user.stravaRefreshToken);
    }
    return user.stravaAccessToken;
  }

  /**
   * Refresh the access token. If Strava rejects the refresh token (the athlete
   * revoked access), the user is marked disconnected and a 401 error is thrown.
   */
  private async refreshAccessToken(
    userId: string,
    refreshToken: string,
  ): Promise<string> {
    const config = this.requireConfig();
    const response = await fetch(`${STRAVA_OAUTH}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    });

    if (response.status === 429) {
      throw new StravaApiError(
        429,
        'Strava rate limit reached',
        this.retryAfter(response),
      );
    }
    if (response.status === 400 || response.status === 401) {
      this.logger.warn(
        `Strava rejected the refresh token for user ${userId}; marking as disconnected`,
      );
      await this.markDisconnected(userId);
      throw new StravaApiError(401, 'Strava authorization has been revoked');
    }
    if (!response.ok) {
      throw new StravaApiError(
        response.status,
        `Failed to refresh Strava token (HTTP ${response.status})`,
      );
    }

    const data = (await response.json()) as StravaTokenResponse;
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        stravaAccessToken: data.access_token,
        stravaRefreshToken: data.refresh_token,
        stravaTokenExpiresAt: new Date(data.expires_at * 1000),
      },
    });
    return data.access_token;
  }

  /** Runner-initiated disconnect: revoke on Strava (best effort) and clear tokens. */
  async disconnect(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isStravaConnected: true, stravaAccessToken: true },
    });

    if (!user || !user.isStravaConnected) {
      return {
        status: 'success' as const,
        message: 'Strava is already disconnected',
      };
    }

    if (user.stravaAccessToken) {
      try {
        await fetch(`${STRAVA_OAUTH}/deauthorize`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${user.stravaAccessToken}` },
        });
      } catch (err) {
        this.logger.warn(
          `Could not deauthorize on Strava: ${errorMessage(err)}`,
        );
      }
    }

    await this.markDisconnected(userId);
    return {
      status: 'success' as const,
      message: 'Strava disconnected successfully',
    };
  }

  async getStatus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isStravaConnected: true, stravaAthleteId: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      status: 'success' as const,
      data: {
        enabled: this.isEnabled,
        isConnected: user.isStravaConnected,
        athleteId: user.stravaAthleteId,
      },
    };
  }

  private async markDisconnected(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        stravaAthleteId: null,
        stravaAccessToken: null,
        stravaRefreshToken: null,
        stravaTokenExpiresAt: null,
        isStravaConnected: false,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // WEBHOOK
  // ---------------------------------------------------------------------------

  /** Subscription handshake: echo hub.challenge only when the verify token matches. */
  verifyWebhookChallenge(
    mode: string,
    token: string,
    challenge: string,
  ): { 'hub.challenge': string } {
    const expected = this.config?.webhookVerifyToken;
    if (
      !expected ||
      mode !== 'subscribe' ||
      !challenge ||
      !token ||
      !this.safeEqual(token, expected)
    ) {
      throw new ForbiddenException('Invalid webhook verification request');
    }
    this.logger.log('Strava webhook subscription verified');
    return { 'hub.challenge': challenge };
  }

  /**
   * Queue an event for background processing so the HTTP response to Strava
   * is sent immediately (Strava expects 200 within 2 seconds).
   */
  enqueueWebhookEvent(event: StravaWebhookEvent): void {
    setImmediate(() => void this.processWithRetry(event, 0));
  }

  private async processWithRetry(
    event: StravaWebhookEvent,
    attempt: number,
  ): Promise<void> {
    try {
      await this.handleWebhookEvent(event);
    } catch (err) {
      if (
        err instanceof StravaApiError &&
        err.status === 429 &&
        attempt < StravaService.RETRY_DELAYS_MS.length
      ) {
        const delay = Math.max(
          StravaService.RETRY_DELAYS_MS[attempt],
          (err.retryAfterSec ?? 0) * 1000,
        );
        this.logger.warn(
          `Strava rate limit hit for ${event.object_type}:${event.object_id}; retry ${attempt + 1} in ${Math.round(delay / 1000)}s`,
        );
        // In-memory retry: lost on restart. Use a persistent queue if volume grows.
        const timer = setTimeout(() => {
          this.retryTimers.delete(timer);
          void this.processWithRetry(event, attempt + 1);
        }, delay);
        timer.unref?.();
        this.retryTimers.add(timer);
        return;
      }
      this.logger.error(
        `Giving up on Strava event ${event.object_type}:${event.object_id}: ${errorMessage(err)}`,
      );
    }
  }

  /**
   * Process one webhook event. Webhook payloads are not signed by Strava, so
   * every state change is confirmed against the Strava API before it is applied.
   * Throws StravaApiError(429) so the caller can retry later.
   */
  async handleWebhookEvent(event: StravaWebhookEvent): Promise<WebhookResult> {
    if (!this.config) {
      return {
        status: 'ignored',
        reason: 'Strava integration is not configured',
      };
    }

    const athleteId = event?.owner_id?.toString();
    const objectId = event?.object_id?.toString();
    if (!athleteId || !objectId) {
      return { status: 'ignored', reason: 'Missing athlete or object ID' };
    }

    this.logger.log(
      `Strava webhook: ${event.object_type}.${event.aspect_type} object=${objectId} athlete=${athleteId}`,
    );

    const user = await this.prisma.user.findUnique({
      where: { stravaAthleteId: athleteId },
      select: { id: true, email: true, stravaRefreshToken: true },
    });
    if (!user) {
      return {
        status: 'ignored',
        reason: 'No First Mile Club member linked to this athlete',
      };
    }

    try {
      if (event.object_type === 'athlete') {
        if (
          event.aspect_type === 'update' &&
          event.updates?.authorized === 'false'
        ) {
          return await this.handleDeauthorization(
            user.id,
            user.stravaRefreshToken,
          );
        }
        return { status: 'ignored', reason: 'Unhandled athlete event' };
      }

      if (event.object_type !== 'activity') {
        return {
          status: 'ignored',
          reason: `Unhandled object type ${event.object_type}`,
        };
      }

      switch (event.aspect_type) {
        case 'create': {
          const existing = await this.findSubmissionByActivity(objectId);
          if (existing) {
            return { status: 'already_processed', submissionId: existing.id };
          }
          return await this.syncActivity(user.id, objectId);
        }
        case 'update':
          return await this.syncActivity(user.id, objectId);
        case 'delete':
          return await this.handleActivityDeleted(user.id, objectId);
        default:
          return {
            status: 'ignored',
            reason: `Unhandled aspect type ${event.aspect_type}`,
          };
      }
    } catch (err) {
      if (err instanceof StravaApiError && err.status === 429) throw err;
      this.logger.error(
        `Error processing Strava event ${event.object_type}:${objectId}: ${errorMessage(err)}`,
      );
      return { status: 'error', reason: errorMessage(err) };
    }
  }

  /**
   * Bring our submission in line with the activity as it is now on Strava:
   * create it, update its distance, or remove it if it no longer qualifies
   * (deleted, changed to a non run/walk type, or made private).
   */
  private async syncActivity(
    userId: string,
    activityId: string,
  ): Promise<WebhookResult> {
    const activity = await this.fetchActivity(userId, activityId);
    const existing = await this.findSubmissionByActivity(activityId);
    const disqualified = this.disqualificationReason(activity);

    if (disqualified) {
      if (existing) {
        return this.removeStravaSubmission(existing);
      }
      return { status: 'ignored', reason: disqualified };
    }

    if (!existing) {
      return this.createStravaSubmission(userId, activity!);
    }
    return this.applyActivityUpdate(existing, activity!);
  }

  private async createStravaSubmission(
    userId: string,
    activity: StravaActivity,
  ): Promise<WebhookResult> {
    const fields = this.toSubmissionFields(activity);
    const activeChallenge = await this.prisma.challenge.findFirst({
      where: { status: 'ACTIVE', scope: 'COMMUNITY_WIDE' },
      select: { id: true },
    });

    let submission: { id: string };
    try {
      submission = await this.prisma.$transaction(async (tx) => {
        const created = await tx.submission.create({
          data: {
            userId,
            challengeId: activeChallenge?.id ?? null,
            ...fields,
            stravaActivityId: activity.id.toString(),
            source: 'STRAVA_AUTO',
            status: 'APPROVED',
            reviewedAt: new Date(),
          },
          select: { id: true },
        });

        await this.adjustCredits(tx, {
          userId,
          challengeId: activeChallenge?.id ?? null,
          deltaKm: fields.distanceKm,
        });
        return created;
      });
    } catch (err) {
      // A concurrent create/update event for the same activity won the race.
      if (isUniqueViolation(err)) {
        const existing = await this.findSubmissionByActivity(
          activity.id.toString(),
        );
        if (existing)
          return { status: 'already_processed', submissionId: existing.id };
      }
      throw err;
    }

    this.logger.log(
      `Auto-synced Strava run ${activity.id}: ${fields.distanceKm} km (submission ${submission.id})`,
    );

    void this.notifications
      .notifyUser(
        userId,
        'STRAVA_RUN_SYNCED',
        'Strava activity synced ⚡',
        `Your ${fields.distanceKm} km Strava run was automatically synced and approved!`,
        { route: 'run_history', submissionId: submission.id },
      )
      .catch((err) =>
        this.logger.error(
          `Failed to send STRAVA_RUN_SYNCED notification: ${errorMessage(err)}`,
        ),
      );

    await this.awardBadgesSafely(submission.id);

    return {
      status: 'synced',
      submissionId: submission.id,
      distanceKm: fields.distanceKm,
    };
  }

  private async applyActivityUpdate(
    existing: StravaSubmissionRef,
    activity: StravaActivity,
  ): Promise<WebhookResult> {
    const fields = this.toSubmissionFields(activity);
    const deltaKm = Number(
      (fields.distanceKm - existing.distanceKm).toFixed(2),
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.submission.update({ where: { id: existing.id }, data: fields });
      if (existing.status === 'APPROVED' && deltaKm !== 0) {
        await this.adjustCredits(tx, {
          userId: existing.userId,
          challengeId: existing.challengeId,
          deltaKm,
        });
      }
    });

    if (existing.status === 'APPROVED' && deltaKm > 0) {
      await this.awardBadgesSafely(existing.id);
    }

    return {
      status: 'updated',
      submissionId: existing.id,
      distanceDeltaKm: deltaKm,
    };
  }

  /**
   * Delete event. The activity must really be gone (or no longer qualify) on
   * Strava before we reverse anything, so a forged delete event cannot wipe a run.
   * Badges already earned are intentionally kept.
   */
  private async handleActivityDeleted(
    userId: string,
    activityId: string,
  ): Promise<WebhookResult> {
    const existing = await this.findSubmissionByActivity(activityId);
    if (!existing) {
      return { status: 'ignored', reason: 'No submission for this activity' };
    }

    const activity = await this.fetchActivity(userId, activityId);
    if (!this.disqualificationReason(activity)) {
      return { status: 'ignored', reason: 'Activity still exists on Strava' };
    }

    return this.removeStravaSubmission(existing);
  }

  private async removeStravaSubmission(
    existing: StravaSubmissionRef,
  ): Promise<WebhookResult> {
    await this.prisma.$transaction(async (tx) => {
      if (existing.status === 'APPROVED') {
        await this.adjustCredits(tx, {
          userId: existing.userId,
          challengeId: existing.challengeId,
          deltaKm: -existing.distanceKm,
        });
      }
      await tx.submission.delete({ where: { id: existing.id } });
    });

    this.logger.log(
      `Removed Strava submission ${existing.id} (${existing.distanceKm} km reversed)`,
    );
    return {
      status: 'removed',
      submissionId: existing.id,
      distanceKm: existing.distanceKm,
    };
  }

  /**
   * Deauthorization event. Confirmed by trying to refresh the token: if Strava
   * still accepts it, the athlete is still authorized and the event is ignored.
   */
  private async handleDeauthorization(
    userId: string,
    refreshToken: string | null,
  ): Promise<WebhookResult> {
    if (refreshToken) {
      try {
        await this.refreshAccessToken(userId, refreshToken);
        return {
          status: 'ignored',
          reason: 'Strava authorization is still valid',
        };
      } catch (err) {
        if (!(err instanceof StravaApiError) || err.status !== 401) throw err;
        // refreshAccessToken already cleared the tokens.
        return { status: 'disconnected', userId };
      }
    }

    await this.markDisconnected(userId);
    return { status: 'disconnected', userId };
  }

  // ---------------------------------------------------------------------------
  // HELPERS
  // ---------------------------------------------------------------------------

  /**
   * Add (or subtract) distance from the runner's total, their challenge entry
   * and the challenge pool. Uses atomic increments, then clamps at 0.
   * Must be called inside a transaction.
   */
  private async adjustCredits(
    tx: Prisma.TransactionClient,
    {
      userId,
      challengeId,
      deltaKm,
    }: { userId: string; challengeId: string | null; deltaKm: number },
  ) {
    if (deltaKm === 0) return;

    const user = await tx.user.update({
      where: { id: userId },
      data: { totalDistanceKm: { increment: deltaKm } },
      select: { totalDistanceKm: true },
    });
    if (user.totalDistanceKm < 0) {
      await tx.user.update({
        where: { id: userId },
        data: { totalDistanceKm: 0 },
      });
    }

    if (!challengeId) return;

    const challenge = await tx.challenge.update({
      where: { id: challengeId },
      data: { currentProgress: { increment: deltaKm } },
      select: { currentProgress: true },
    });
    if (challenge.currentProgress < 0) {
      await tx.challenge.update({
        where: { id: challengeId },
        data: { currentProgress: 0 },
      });
    }

    const participant = await tx.challengeParticipant.findUnique({
      where: { challengeId_userId: { challengeId, userId } },
      select: { id: true, individualKm: true },
    });
    if (participant) {
      await tx.challengeParticipant.update({
        where: { id: participant.id },
        data: { individualKm: Math.max(0, participant.individualKm + deltaKm) },
      });
    } else if (deltaKm > 0) {
      await tx.challengeParticipant.create({
        data: { challengeId, userId, individualKm: deltaKm },
      });
    }
  }

  private async awardBadgesSafely(submissionId: string) {
    try {
      await this.badgeAward.onSubmissionApproved(submissionId);
    } catch (err) {
      this.logger.error(
        `Badge award failed for submission ${submissionId}: ${errorMessage(err)}`,
      );
    }
  }

  private findSubmissionByActivity(
    activityId: string,
  ): Promise<StravaSubmissionRef | null> {
    return this.prisma.submission.findUnique({
      where: { stravaActivityId: activityId },
      select: {
        id: true,
        userId: true,
        challengeId: true,
        distanceKm: true,
        status: true,
      },
    });
  }

  /** Activity from Strava, or null if it no longer exists / is not visible to us. */
  private async fetchActivity(
    userId: string,
    activityId: string,
  ): Promise<StravaActivity | null> {
    const accessToken = await this.getValidAccessToken(userId);
    const response = await fetch(
      `${STRAVA_API}/activities/${encodeURIComponent(activityId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    if (response.status === 404) return null;
    if (response.status === 429) {
      throw new StravaApiError(
        429,
        'Strava rate limit reached',
        this.retryAfter(response),
      );
    }
    if (!response.ok) {
      throw new StravaApiError(
        response.status,
        `Failed to fetch activity ${activityId} (HTTP ${response.status})`,
      );
    }
    return (await response.json()) as StravaActivity;
  }

  /** Why an activity should not count toward First Mile Club, or null if it counts. */
  private disqualificationReason(
    activity: StravaActivity | null,
  ): string | null {
    if (!activity) return 'Activity no longer exists on Strava';

    const isRunOrWalk =
      RUN_WALK_TYPES.has(activity.sport_type ?? '') ||
      RUN_WALK_TYPES.has(activity.type);
    if (!isRunOrWalk)
      return `Activity type ${activity.sport_type ?? activity.type} is not a run/walk`;

    if (activity.private === true || activity.visibility === 'only_me')
      return 'Activity is private';

    if (activity.distance / 1000 <= MIN_DISTANCE_KM)
      return 'Distance too short';

    return null;
  }

  private toSubmissionFields(activity: StravaActivity) {
    const distanceKm = Number((activity.distance / 1000).toFixed(2));
    const durationSeconds = activity.moving_time || activity.elapsed_time || 0;

    const hours = Math.floor(durationSeconds / 3600);
    const minutes = Math.floor((durationSeconds % 3600) / 60);
    const seconds = durationSeconds % 60;
    const pad = (n: number) => n.toString().padStart(2, '0');
    const duration =
      hours > 0
        ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
        : `${pad(minutes)}:${pad(seconds)}`;

    const secPerKm = distanceKm > 0 ? durationSeconds / distanceKm : 0;
    let paceMin = Math.floor(secPerKm / 60);
    let paceSec = Math.round(secPerKm % 60);
    if (paceSec === 60) {
      paceMin += 1;
      paceSec = 0;
    }

    const isWalk = activity.sport_type === 'Walk' || activity.type === 'Walk';
    const activityType: ActivityType = isWalk ? 'WALKING' : 'RUNNING';

    return {
      activityType,
      distanceKm,
      duration,
      pace: `${paceMin}:${pad(paceSec)} /km`,
      runDate: new Date(activity.start_date || Date.now()),
      summaryPolyline: activity.map?.summary_polyline || null,
    };
  }

  private retryAfter(response: Response): number | undefined {
    const value = Number(response.headers.get('retry-after'));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  }

  private safeEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
  }
}
