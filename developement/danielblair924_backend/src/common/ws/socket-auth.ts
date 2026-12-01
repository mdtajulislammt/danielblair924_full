import type { JwtService } from '@nestjs/jwt';
import type { Socket } from 'socket.io';
import type { PrismaService } from '../../prisma/prisma.service.js';

export interface SocketUser {
  id: string;
  role: string;
  fname: string | null;
  lname: string | null;
  username: string | null;
  avatarUrl: string | null;
  isChatBanned: boolean;
}

interface AccessTokenPayload {
  sub?: string;
  type?: string;
  sid?: string;
}

/** Bearer token from `handshake.auth.token`, falling back to the Authorization header. */
export function extractSocketToken(socket: Socket): string | null {
  const auth = socket.handshake.auth as { token?: unknown } | undefined;
  if (typeof auth?.token === 'string' && auth.token) {
    return auth.token.startsWith('Bearer ') ? auth.token.slice(7) : auth.token;
  }
  const header = socket.handshake.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return null;
}

/**
 * Verifies an access token with the same secret as the REST API (JWT_SECRET)
 * and the same session/suspension rules as JwtStrategy. Returns null when
 * the socket must be rejected. There is no fallback secret.
 */
export async function authenticateSocketToken(
  token: string | null,
  jwtService: JwtService,
  prisma: PrismaService,
): Promise<SocketUser | null> {
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return null;

  let payload: AccessTokenPayload;
  try {
    payload = await jwtService.verifyAsync<AccessTokenPayload>(token, {
      secret,
    });
  } catch {
    return null;
  }

  if (!payload?.sub || (payload.type && payload.type !== 'access')) return null;

  if (payload.sid) {
    const session = await prisma.userSession.findUnique({
      where: { id: payload.sid },
      select: { expiresAt: true },
    });
    if (!session || session.expiresAt <= new Date()) return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      role: true,
      status: true,
      fname: true,
      lname: true,
      username: true,
      avatarUrl: true,
      isChatBanned: true,
    },
  });

  if (!user || user.status === 'SUSPENDED') return null;

  return {
    id: user.id,
    role: user.role,
    fname: user.fname,
    lname: user.lname,
    username: user.username,
    avatarUrl: user.avatarUrl,
    isChatBanned: user.isChatBanned,
  };
}
