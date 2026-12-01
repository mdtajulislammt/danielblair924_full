import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { ChatService } from './chat.service.js';
import { ChatGateway } from './chat.gateway.js';
import { AdminChatQueryDto } from './dto/chat.dto.js';

/** Club Chat moderation for the admin dashboard. */
@Controller('admin/chat')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPERADMIN')
export class AdminChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly chatGateway: ChatGateway,
  ) {}

  @Get('messages')
  async list(@Query() query: AdminChatQueryDto) {
    return {
      status: 'success',
      data: await this.chatService.adminListMessages(query),
    };
  }

  @Delete('messages/:id')
  async deleteMessage(
    @CurrentUser('id') adminId: string,
    @CurrentUser('role') role: string,
    @Param('id', ParseUUIDPipe) messageId: string,
  ) {
    const result = await this.chatService.deleteMessage(messageId, {
      id: adminId,
      role,
    });
    this.chatGateway.broadcastDeleted(result.roomId, result.messageId);
    return { status: 'success', message: 'Message deleted', data: result };
  }

  @Post('users/:id/ban')
  async ban(@Param('id', ParseUUIDPipe) userId: string) {
    const data = await this.chatService.setChatBan(userId, true);
    await this.chatGateway.disconnectUser(
      userId,
      'chat_banned',
      'You have been removed from Club Chat',
    );
    return {
      status: 'success',
      message: 'Member removed from Club Chat',
      data,
    };
  }

  @Post('users/:id/unban')
  async unban(@Param('id', ParseUUIDPipe) userId: string) {
    const data = await this.chatService.setChatBan(userId, false);
    return {
      status: 'success',
      message: 'Member can use Club Chat again',
      data,
    };
  }
}
