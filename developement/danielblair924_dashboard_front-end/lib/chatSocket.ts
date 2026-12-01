import { io, Socket } from "socket.io-client";
import { AppConfig } from "@/config/app.config";
import { CookieHelper } from "@/helper/cookie.helper";

/**
 * Socket for the Club Chat namespace (/chat). Separate from the notifications
 * socket so moderation can connect and disconnect with the chat page.
 */
export function createChatSocket(): Socket | null {
  if (typeof window === "undefined") return null;

  const token =
    CookieHelper.get({ key: "token" }) ||
    CookieHelper.get({ key: "accessToken" }) ||
    "";
  if (!token) return null;

  const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || AppConfig().app.url;

  return io(`${socketUrl}/chat`, {
    path: "/socket.io",
    auth: { token },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });
}
