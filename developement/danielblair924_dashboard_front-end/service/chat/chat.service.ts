import { Fetch } from "../../lib/Fetch";
import { unwrap } from "../../lib/apiResponse";

export interface ChatAuthor {
  id: string;
  name: string;
  avatarUrl: string | null;
  role: string;
  memberLabel: string;
  badgeCount: number;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  type: "TEXT" | "IMAGE" | "SYSTEM" | string;
  content: string | null;
  imageUrl: string | null;
  isDeleted: boolean;
  createdAt: string;
  user: ChatAuthor;
  replyTo: {
    id: string;
    content: string | null;
    hasImage: boolean;
    isDeleted: boolean;
    userName: string;
  } | null;
}

export interface ModerationMessage extends ChatMessage {
  reportCount: number;
  author: { email: string; isChatBanned: boolean };
}

export interface ModerationPage {
  items: ModerationMessage[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface ModerationQuery {
  search?: string;
  reportedOnly?: boolean;
  cursor?: string | null;
  limit?: number;
}

export const ChatModerationService = {
  getMessages: async (query: ModerationQuery = {}): Promise<ModerationPage> => {
    const params = new URLSearchParams();
    if (query.search) params.set("search", query.search);
    if (query.reportedOnly) params.set("reportedOnly", "true");
    if (query.cursor) params.set("cursor", query.cursor);
    params.set("limit", String(query.limit ?? 30));
    const response = await Fetch.get(`/admin/chat/messages?${params.toString()}`);
    return unwrap<ModerationPage>(response);
  },

  deleteMessage: async (messageId: string) => {
    return unwrap(await Fetch.delete(`/admin/chat/messages/${messageId}`));
  },

  banUser: async (userId: string) => {
    return unwrap(await Fetch.post(`/admin/chat/users/${userId}/ban`, {}));
  },

  unbanUser: async (userId: string) => {
    return unwrap(await Fetch.post(`/admin/chat/users/${userId}/unban`, {}));
  },
};
