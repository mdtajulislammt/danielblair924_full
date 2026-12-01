import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from '../prisma/prisma.module.js';
import { NewsModule } from '../news/news.module.js';
import { ChatService } from './chat.service.js';
import { ChatGateway } from './chat.gateway.js';
import { ChatController } from './chat.controller.js';
import { AdminChatController } from './admin-chat.controller.js';

@Module({
  // JwtService is used only to verify tokens; the secret (JWT_SECRET) is passed
  // explicitly at verify time, with no fallback.
  imports: [PrismaModule, NewsModule, JwtModule.register({})],
  controllers: [ChatController, AdminChatController],
  providers: [ChatService, ChatGateway],
  exports: [ChatService],
})
export class ChatModule {}
