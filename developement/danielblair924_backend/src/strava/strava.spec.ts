import { jest } from '@jest/globals';
import {
  ForbiddenException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { StravaApiError, StravaService } from './strava.service.js';
import { StravaController } from './strava.controller.js';
import { createOAuthState, verifyOAuthState } from './strava-oauth-state.js';

// Test-only values; nothing here is a real credential.
const TEST_ENV = {
  STRAVA_CLIENT_ID: '12345',
  STRAVA_CLIENT_SECRET: 'test-client-secret',
  STRAVA_REDIRECT_URI: 'https://api.example.test/api/strava/callback',
  STRAVA_WEBHOOK_VERIFY_TOKEN: 'test-verify-token',
  APP_DEEP_LINK_SCHEME: 'firstmileclub',
  JWT_SECRET: 'test-jwt-secret',
};

const USER_ID = 'user-1';
const ATHLETE_ID = '987';
const ACTIVITY_ID = '555';
const CHALLENGE_ID = 'challenge-ratw';

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function runActivity(overrides: Record<string, unknown> = {}) {
  return {
    id: Number(ACTIVITY_ID),
    name: 'Morning Run',
    distance: 5200,
    moving_time: 1560,
    elapsed_time: 1600,
    type: 'Run',
    sport_type: 'Run',
    start_date: '2026-11-30T07:00:00Z',
    private: false,
    visibility: 'everyone',
    map: { summary_polyline: 'abc' },
    ...overrides,
  };
}

function createPrismaMock() {
  const prisma: any = {
    user: { findUnique: jest.fn(), update: jest.fn() },
    submission: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    challenge: { findFirst: jest.fn(), update: jest.fn() },
    challengeParticipant: {
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
  };
  prisma.$transaction = jest.fn((callback: any) => callback(prisma));

  // Linked runner (webhook lookup by athlete) and a valid, unexpired token (lookup by id).
  prisma.user.findUnique.mockImplementation(async ({ where }: any) => {
    if (where.stravaAthleteId === ATHLETE_ID) {
      return {
        id: USER_ID,
        email: 'runner@example.test',
        stravaRefreshToken: 'refresh-token',
      };
    }
    if (where.id === USER_ID) {
      return {
        stravaAccessToken: 'access-token',
        stravaRefreshToken: 'refresh-token',
        stravaTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
      };
    }
    return null;
  });
  prisma.user.update.mockResolvedValue({ totalDistanceKm: 20 });
  prisma.challenge.update.mockResolvedValue({ currentProgress: 200 });
  prisma.submission.findUnique.mockResolvedValue(null);
  prisma.challenge.findFirst.mockResolvedValue({ id: CHALLENGE_ID });
  return prisma;
}

describe('StravaService', () => {
  const savedEnv = { ...process.env };
  let prisma: any;
  let notifications: any;
  let badgeAward: any;
  let fetchMock: any;
  let service: StravaService;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(() => {
    Object.assign(process.env, TEST_ENV);
    prisma = createPrismaMock();
    notifications = { notifyUser: jest.fn(() => Promise.resolve()) };
    badgeAward = { onSubmissionApproved: jest.fn(() => Promise.resolve([])) };
    fetchMock = jest.fn();
    global.fetch = fetchMock;
    service = new StravaService(prisma, notifications, badgeAward);
  });

  afterEach(() => {
    service.onModuleDestroy();
    process.env = { ...savedEnv };
    jest.clearAllMocks();
  });

  const event = (aspect: string, extra: Record<string, unknown> = {}) => ({
    object_type: 'activity',
    aspect_type: aspect,
    object_id: Number(ACTIVITY_ID),
    owner_id: Number(ATHLETE_ID),
    ...extra,
  });

  const existingSubmission = (overrides: Record<string, unknown> = {}) => ({
    id: 'sub-1',
    userId: USER_ID,
    challengeId: CHALLENGE_ID,
    distanceKm: 5,
    status: 'APPROVED',
    ...overrides,
  });

  describe('configuration', () => {
    it('disables Strava endpoints when required env vars are missing', async () => {
      delete process.env.STRAVA_CLIENT_SECRET;
      const disabled = new StravaService(prisma, notifications, badgeAward);

      expect(disabled.isEnabled).toBe(false);
      expect(() => disabled.getAuthorizeUrl(USER_ID)).toThrow(
        ServiceUnavailableException,
      );
      expect(() =>
        disabled.verifyWebhookChallenge('subscribe', 'anything', 'c'),
      ).toThrow(ForbiddenException);
      await expect(
        disabled.handleWebhookEvent(event('create') as any),
      ).resolves.toEqual(expect.objectContaining({ status: 'ignored' }));
    });
  });

  describe('OAuth state', () => {
    it('signs the userId into the authorize URL state', () => {
      const { url } = service.getAuthorizeUrl(USER_ID);
      const state = new URL(url).searchParams.get('state')!;

      expect(state).not.toBe(USER_ID);
      expect(service.resolveOAuthState(state)).toBe(USER_ID);
      expect(new URL(url).searchParams.get('scope')).toBe(
        'read,activity:read_all',
      );
    });

    it('rejects tampered and expired state', () => {
      const state = createOAuthState(USER_ID);
      const [payload, signature] = state.split('.');
      const forgedPayload = Buffer.from(
        JSON.stringify({ uid: 'victim', exp: Date.now() + 60_000, n: 'x' }),
      ).toString('base64url');

      expect(verifyOAuthState(`${forgedPayload}.${signature}`)).toBeNull();
      expect(verifyOAuthState(`${payload}.bad-signature`)).toBeNull();
      expect(verifyOAuthState(USER_ID)).toBeNull();
      expect(verifyOAuthState(state, Date.now() + 11 * 60_000)).toBeNull();
    });
  });

  describe('webhook verification', () => {
    it('echoes hub.challenge when the verify token matches', () => {
      expect(
        service.verifyWebhookChallenge(
          'subscribe',
          'test-verify-token',
          'challenge-123',
        ),
      ).toEqual({
        'hub.challenge': 'challenge-123',
      });
    });

    it('returns 403 on a verify token mismatch', () => {
      expect(() =>
        service.verifyWebhookChallenge(
          'subscribe',
          'wrong-token',
          'challenge-123',
        ),
      ).toThrow(ForbiddenException);
      expect(() =>
        service.verifyWebhookChallenge('unsubscribe', 'test-verify-token', 'c'),
      ).toThrow(ForbiddenException);
    });
  });

  describe('activity create', () => {
    it('creates an APPROVED submission, credits distance and challenge, and awards badges', async () => {
      fetchMock.mockResolvedValueOnce(json(runActivity()));
      prisma.submission.create.mockResolvedValue({ id: 'sub-new' });
      prisma.challengeParticipant.findUnique.mockResolvedValue(null);

      const result = await service.handleWebhookEvent(event('create') as any);

      expect(result).toEqual({
        status: 'synced',
        submissionId: 'sub-new',
        distanceKm: 5.2,
      });
      expect(prisma.submission.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: USER_ID,
            challengeId: CHALLENGE_ID,
            distanceKm: 5.2,
            status: 'APPROVED',
            source: 'STRAVA_AUTO',
            stravaActivityId: ACTIVITY_ID,
            activityType: 'RUNNING',
          }),
        }),
      );
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { totalDistanceKm: { increment: 5.2 } },
        }),
      );
      expect(prisma.challenge.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: CHALLENGE_ID },
          data: { currentProgress: { increment: 5.2 } },
        }),
      );
      expect(prisma.challengeParticipant.create).toHaveBeenCalledWith({
        data: { challengeId: CHALLENGE_ID, userId: USER_ID, individualKm: 5.2 },
      });
      expect(badgeAward.onSubmissionApproved).toHaveBeenCalledWith('sub-new');
      expect(notifications.notifyUser).toHaveBeenCalledWith(
        USER_ID,
        'STRAVA_RUN_SYNCED',
        expect.any(String),
        expect.stringContaining('5.2 km'),
        expect.any(Object),
      );
    });

    it('skips an activity that was already synced without calling Strava', async () => {
      prisma.submission.findUnique.mockResolvedValue(existingSubmission());

      const result = await service.handleWebhookEvent(event('create') as any);

      expect(result).toEqual({
        status: 'already_processed',
        submissionId: 'sub-1',
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(prisma.submission.create).not.toHaveBeenCalled();
    });

    it('ignores non run/walk activities', async () => {
      fetchMock.mockResolvedValueOnce(
        json(runActivity({ type: 'Ride', sport_type: 'Ride' })),
      );

      const result = await service.handleWebhookEvent(event('create') as any);

      expect(result.status).toBe('ignored');
      expect(prisma.submission.create).not.toHaveBeenCalled();
    });

    it('surfaces Strava rate limiting (429) so the event can be retried', async () => {
      fetchMock.mockResolvedValueOnce(
        json({ message: 'Rate Limit Exceeded' }, 429, { 'retry-after': '900' }),
      );

      await expect(
        service.handleWebhookEvent(event('create') as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 429, retryAfterSec: 900 }),
      );
      expect(prisma.submission.create).not.toHaveBeenCalled();
    });

    it('refreshes an expired token before calling the activities API', async () => {
      prisma.user.findUnique.mockImplementation(async ({ where }: any) =>
        where.stravaAthleteId
          ? {
              id: USER_ID,
              email: 'runner@example.test',
              stravaRefreshToken: 'refresh-token',
            }
          : {
              stravaAccessToken: 'old-token',
              stravaRefreshToken: 'refresh-token',
              stravaTokenExpiresAt: new Date(Date.now() - 1000),
            },
      );
      fetchMock
        .mockResolvedValueOnce(
          json({
            access_token: 'new-token',
            refresh_token: 'new-refresh',
            expires_at: 2_000_000_000,
          }),
        )
        .mockResolvedValueOnce(json(runActivity()));
      prisma.submission.create.mockResolvedValue({ id: 'sub-new' });

      await service.handleWebhookEvent(event('create') as any);

      const activityCall = fetchMock.mock.calls[1];
      expect(activityCall[1].headers.Authorization).toBe('Bearer new-token');
    });
  });

  describe('activity update', () => {
    it('applies the distance difference to the runner, challenge and participant', async () => {
      prisma.submission.findUnique.mockResolvedValue(
        existingSubmission({ distanceKm: 5 }),
      );
      prisma.challengeParticipant.findUnique.mockResolvedValue({
        id: 'cp-1',
        individualKm: 12,
      });
      fetchMock.mockResolvedValueOnce(json(runActivity({ distance: 8000 })));

      const result = await service.handleWebhookEvent(
        event('update', { updates: { title: 'x' } }) as any,
      );

      expect(result).toEqual({
        status: 'updated',
        submissionId: 'sub-1',
        distanceDeltaKm: 3,
      });
      expect(prisma.submission.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'sub-1' },
          data: expect.objectContaining({ distanceKm: 8 }),
        }),
      );
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { totalDistanceKm: { increment: 3 } },
        }),
      );
      expect(prisma.challenge.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { currentProgress: { increment: 3 } },
        }),
      );
      expect(prisma.challengeParticipant.update).toHaveBeenCalledWith({
        where: { id: 'cp-1' },
        data: { individualKm: 15 },
      });
      expect(badgeAward.onSubmissionApproved).toHaveBeenCalledWith('sub-1');
    });

    it('removes the submission when the activity becomes private', async () => {
      prisma.submission.findUnique.mockResolvedValue(
        existingSubmission({ distanceKm: 5 }),
      );
      fetchMock.mockResolvedValueOnce(
        json(runActivity({ private: true, visibility: 'only_me' })),
      );

      const result = await service.handleWebhookEvent(
        event('update', { updates: { private: 'true' } }) as any,
      );

      expect(result).toEqual({
        status: 'removed',
        submissionId: 'sub-1',
        distanceKm: 5,
      });
      expect(prisma.submission.delete).toHaveBeenCalledWith({
        where: { id: 'sub-1' },
      });
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { totalDistanceKm: { increment: -5 } },
        }),
      );
    });

    it('creates the submission when an activity becomes a run', async () => {
      fetchMock.mockResolvedValueOnce(json(runActivity()));
      prisma.submission.create.mockResolvedValue({ id: 'sub-new' });

      const result = await service.handleWebhookEvent(
        event('update', { updates: { type: 'Run' } }) as any,
      );

      expect(result.status).toBe('synced');
    });
  });

  describe('activity delete', () => {
    it('subtracts distance (never below 0) and deletes the submission when the activity is gone', async () => {
      prisma.submission.findUnique.mockResolvedValue(
        existingSubmission({ distanceKm: 5 }),
      );
      prisma.challengeParticipant.findUnique.mockResolvedValue({
        id: 'cp-1',
        individualKm: 3,
      });
      prisma.user.update.mockResolvedValueOnce({ totalDistanceKm: -1 });
      fetchMock.mockResolvedValueOnce(
        json({ message: 'Record Not Found' }, 404),
      );

      const result = await service.handleWebhookEvent(event('delete') as any);

      expect(result).toEqual({
        status: 'removed',
        submissionId: 'sub-1',
        distanceKm: 5,
      });
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { totalDistanceKm: { increment: -5 } },
        }),
      );
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: USER_ID },
        data: { totalDistanceKm: 0 },
      });
      expect(prisma.challengeParticipant.update).toHaveBeenCalledWith({
        where: { id: 'cp-1' },
        data: { individualKm: 0 },
      });
      expect(prisma.submission.delete).toHaveBeenCalledWith({
        where: { id: 'sub-1' },
      });
      expect(badgeAward.onSubmissionApproved).not.toHaveBeenCalled();
    });

    it('ignores a delete event when the activity still exists on Strava (forged event)', async () => {
      prisma.submission.findUnique.mockResolvedValue(existingSubmission());
      fetchMock.mockResolvedValueOnce(json(runActivity()));

      const result = await service.handleWebhookEvent(event('delete') as any);

      expect(result.status).toBe('ignored');
      expect(prisma.submission.delete).not.toHaveBeenCalled();
    });
  });

  describe('athlete deauthorization', () => {
    const deauth = {
      object_type: 'athlete',
      aspect_type: 'update',
      object_id: Number(ATHLETE_ID),
      owner_id: Number(ATHLETE_ID),
      updates: { authorized: 'false' },
    };

    it('clears tokens and marks the runner disconnected once Strava confirms the revocation', async () => {
      fetchMock.mockResolvedValueOnce(json({ message: 'Bad Request' }, 400));

      const result = await service.handleWebhookEvent(deauth as any);

      expect(result).toEqual({ status: 'disconnected', userId: USER_ID });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: USER_ID },
        data: {
          stravaAthleteId: null,
          stravaAccessToken: null,
          stravaRefreshToken: null,
          stravaTokenExpiresAt: null,
          isStravaConnected: false,
        },
      });
    });

    it('ignores the event if the authorization is in fact still valid', async () => {
      fetchMock.mockResolvedValueOnce(
        json({
          access_token: 'a',
          refresh_token: 'r',
          expires_at: 2_000_000_000,
        }),
      );

      const result = await service.handleWebhookEvent(deauth as any);

      expect(result.status).toBe('ignored');
      expect(prisma.user.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isStravaConnected: false }),
        }),
      );
    });
  });

  it('ignores events for athletes not linked to any runner', async () => {
    const result = await service.handleWebhookEvent({
      ...event('create'),
      owner_id: 1,
    } as any);
    expect(result.status).toBe('ignored');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('StravaApiError carries status and retry-after', () => {
    const err = new StravaApiError(429, 'limited', 60);
    expect(err.status).toBe(429);
    expect(err.retryAfterSec).toBe(60);
  });
});

describe('StravaController', () => {
  let stravaService: any;
  let controller: StravaController;

  function mockResponse() {
    const res: any = {};
    res.setHeader = jest.fn(() => res);
    res.redirect = jest.fn(() => res);
    res.status = jest.fn(() => res);
    res.type = jest.fn(() => res);
    res.send = jest.fn(() => res);
    return res;
  }

  const MOBILE_UA =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile';
  const DESKTOP_UA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15';

  beforeEach(() => {
    stravaService = {
      isEnabled: true,
      resolveOAuthState: jest.fn((state: string) =>
        state === 'good-state' ? USER_ID : null,
      ),
      exchangeToken: jest.fn(() => Promise.resolve({ status: 'success' })),
      buildAppDeepLink: jest.fn(
        (params: Record<string, string>) =>
          `firstmileclub://strava-connected?${new URLSearchParams(params)}`,
      ),
      enqueueWebhookEvent: jest.fn(),
    };
    controller = new StravaController(stravaService);
  });

  it('redirects phones back into the app after a successful connection', async () => {
    const res = mockResponse();
    await controller.handleCallback(
      'code-1',
      'good-state',
      undefined,
      'read,activity:read_all',
      MOBILE_UA,
      res,
    );

    expect(stravaService.exchangeToken).toHaveBeenCalledWith(USER_ID, 'code-1');
    expect(res.redirect).toHaveBeenCalledWith(
      302,
      'firstmileclub://strava-connected?status=success',
    );
  });

  it('rejects a forged state without exchanging the code', async () => {
    const res = mockResponse();
    await controller.handleCallback(
      'code-1',
      'forged',
      undefined,
      'read,activity:read_all',
      MOBILE_UA,
      res,
    );

    expect(stravaService.exchangeToken).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(
      302,
      'firstmileclub://strava-connected?status=error&reason=invalid_state',
    );
  });

  it('serves a fallback page on desktop without echoing query input', async () => {
    const res = mockResponse();
    await controller.handleCallback(
      undefined,
      undefined,
      '<script>alert(1)</script>',
      undefined,
      DESKTOP_UA,
      res,
    );

    expect(res.status).toHaveBeenCalledWith(400);
    const html = res.send.mock.calls[0][0] as string;
    expect(html).toContain('Return to First Mile Club');
    expect(html).not.toContain('<script>alert(1)</script>');
  });

  it('acknowledges webhook events immediately and processes them in the background', () => {
    const payload = {
      object_type: 'activity',
      aspect_type: 'create',
      object_id: 1,
      owner_id: 2,
    };
    expect(controller.handleWebhook(payload as any)).toEqual({
      received: true,
    });
    expect(stravaService.enqueueWebhookEvent).toHaveBeenCalledWith(payload);
  });
});
