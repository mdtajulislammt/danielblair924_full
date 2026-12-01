import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile as UploadedFileDecorator,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { MediaService } from '../news/media.service.js';
import type { UploadedFile } from '../news/media.service.js';
import { ChatService } from './chat.service.js';
import { ChatHistoryQueryDto, ReportMessageDto } from './dto/chat.dto.js';
import {
  CHAT_IMAGE_MAX_BYTES,
  CHAT_IMAGE_MIME_TYPES,
} from './chat.constants.js';

/** Club Chat REST: history and image upload. Sending happens over the socket. */
@Controller('chat')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly mediaService: MediaService,
  ) {}

  /** GET /api/chat/messages?roomId=club-general&cursor=<id>&limit=30 */
  @Get('messages')
  async getMessages(@Query() query: ChatHistoryQueryDto) {
    return {
      status: 'success',
      data: await this.chatService.listMessages(query),
    };
  }

  /** POST /api/chat/media (multipart "file": jpg/png/webp, max 5MB) → { imageUrl } */
  @Post('media')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: CHAT_IMAGE_MAX_BYTES } }),
  )
  async uploadMedia(
    @CurrentUser('id') userId: string,
    @UploadedFileDecorator() file: UploadedFile,
  ) {
    if (!file) {
      throw new BadRequestException('File is required (field name: "file").');
    }
    if (!CHAT_IMAGE_MIME_TYPES.includes(file.mimetype)) {
      throw new BadRequestException(
        'Only JPG, PNG or WEBP images can be sent.',
      );
    }
    await this.chatService.assertCanChat(userId);

    const result = await this.mediaService.saveFile(file, 'chat');
    return { status: 'success', data: { imageUrl: result.url } };
  }

  /** POST /api/chat/messages/:id/report */
  @Post('messages/:id/report')
  async report(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) messageId: string,
    @Body() dto: ReportMessageDto,
  ) {
    const data = await this.chatService.reportMessage(
      messageId,
      userId,
      dto.reason,
    );
    return {
      status: 'success',
      message: 'Thanks, an admin will review this message.',
      data,
    };
  }
}
