import {
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { StravaService } from './strava.service.js';
// Type-only on purpose: a plain interface means the global whitelist ValidationPipe
// leaves Strava's payload untouched instead of stripping undecorated fields.
import type { StravaWebhookEvent } from './strava.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { StravaExchangeTokenDto } from './dto/strava.dto.js';
import {
  isMobileUserAgent,
  renderStravaCallbackPage,
  StravaCallbackResult,
} from './strava-callback.page.js';

@Controller('strava')
export class StravaController {
  constructor(private readonly stravaService: StravaService) {}

  /** Strava authorize URL for the signed-in runner (503 if Strava is not configured). */
  @Get('auth-url')
  @UseGuards(JwtAuthGuard)
  getAuthUrl(@CurrentUser('id') userId: string) {
    return this.stravaService.getAuthorizeUrl(userId);
  }

  /**
   * OAuth redirect from Strava (opened in the runner's browser, no JWT).
   * Phones are redirected straight back into the app via
   * `firstmileclub://strava-connected?status=...`; other browsers get a page
   * with a "Return to First Mile Club" button.
   */
  @Get('callback')
  async handleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Query('scope') scope: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
    @Res() res: Response,
  ) {
    const result = await this.completeOAuth({ code, state, error, scope });
    const deepLink = this.stravaService.buildAppDeepLink(
      result.status === 'success'
        ? { status: 'success' }
        : { status: 'error', reason: result.reason },
    );

    res.setHeader('Cache-Control', 'no-store');

    if (isMobileUserAgent(userAgent)) {
      return res.redirect(HttpStatus.FOUND, deepLink);
    }

    return res
      .status(
        result.status === 'success' ? HttpStatus.OK : HttpStatus.BAD_REQUEST,
      )
      .type('html')
      .send(renderStravaCallbackPage(result, deepLink));
  }

  private async completeOAuth(params: {
    code?: string;
    state?: string;
    error?: string;
    scope?: string;
  }): Promise<StravaCallbackResult> {
    if (!this.stravaService.isEnabled)
      return { status: 'error', reason: 'not_configured' };
    if (params.error) {
      return {
        status: 'error',
        reason:
          params.error === 'access_denied' ? 'access_denied' : 'strava_error',
      };
    }
    if (!params.code) return { status: 'error', reason: 'missing_code' };

    const userId = this.stravaService.resolveOAuthState(params.state);
    if (!userId) return { status: 'error', reason: 'invalid_state' };

    // Strava lets the athlete untick scopes; without activity access nothing can sync.
    if (params.scope !== undefined && !params.scope.includes('activity:read')) {
      return { status: 'error', reason: 'missing_scope' };
    }

    try {
      await this.stravaService.exchangeToken(userId, params.code);
      return { status: 'success' };
    } catch (err) {
      return {
        status: 'error',
        reason:
          err instanceof ConflictException
            ? 'athlete_already_linked'
            : 'exchange_failed',
      };
    }
  }

  /** Direct token exchange for clients that complete OAuth natively. */
  @Post('exchange')
  @UseGuards(JwtAuthGuard)
  async exchangeToken(
    @CurrentUser('id') userId: string,
    @Body() dto: StravaExchangeTokenDto,
  ) {
    return this.stravaService.exchangeToken(userId, dto.code);
  }

  @Get('status')
  @UseGuards(JwtAuthGuard)
  async getStatus(@CurrentUser('id') userId: string) {
    return this.stravaService.getStatus(userId);
  }

  @Post('disconnect')
  @UseGuards(JwtAuthGuard)
  async disconnect(@CurrentUser('id') userId: string) {
    return this.stravaService.disconnect(userId);
  }

  /**
   * Webhook subscription handshake (GET). Responds `{"hub.challenge": "..."}`
   * when hub.verify_token matches STRAVA_WEBHOOK_VERIFY_TOKEN, otherwise 403.
   */
  @Get('webhook')
  verifyWebhook(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
  ) {
    return this.stravaService.verifyWebhookChallenge(mode, token, challenge);
  }

  /** Webhook events (POST). Acknowledged immediately; processed in the background. */
  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  handleWebhook(@Body() event: StravaWebhookEvent) {
    this.stravaService.enqueueWebhookEvent(event);
    return { received: true };
  }
}
