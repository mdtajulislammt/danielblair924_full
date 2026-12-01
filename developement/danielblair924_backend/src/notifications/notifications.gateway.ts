import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service.js';
import { checkCorsOrigin } from '../common/config/cors.js';
import {
  authenticateSocketToken,
  extractSocketToken,
} from '../common/ws/socket-auth.js';

@WebSocketGateway({
  cors: {
    origin: checkCorsOrigin,
    credentials: true,
  },
  path: '/socket.io',
})
export class NotificationsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(NotificationsGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const user = await authenticateSocketToken(
        extractSocketToken(client),
        this.jwtService,
        this.prisma,
      );

      if (!user) {
        this.logger.debug(
          `Rejecting unauthenticated websocket client: ${client.id}`,
        );
        client.disconnect(true);
        return;
      }

      // Attach user to socket data and join individual user room
      (client.data as { userId?: string; role?: string }).userId = user.id;
      (client.data as { userId?: string; role?: string }).role = user.role;
      await client.join(`user:${user.id}`);

      // If user is ADMIN or SUPERADMIN, also join admins room
      if (user.role === 'ADMIN' || user.role === 'SUPERADMIN') {
        await client.join('admins');
      }

      this.logger.debug(
        `Websocket client connected: ${client.id} (user: ${user.id}, role: ${user.role})`,
      );
    } catch (err) {
      this.logger.debug(
        `Failed websocket authentication for ${client.id}: ${err instanceof Error ? err.message : String(err)}`,
      );
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(`Websocket client disconnected: ${client.id}`);
  }

  emitToUser(userId: string, event: string, data: any) {
    if (this.server) {
      this.server.to(`user:${userId}`).emit(event, data);
    }
  }

  emitToAdmins(event: string, data: any) {
    if (this.server) {
      this.server.to('admins').emit(event, data);
    }
  }
}
