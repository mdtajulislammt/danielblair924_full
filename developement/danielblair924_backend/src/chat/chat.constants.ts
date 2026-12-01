/** The single club-wide room. Add rooms here to open more channels. */
export const DEFAULT_CHAT_ROOM = 'club-general';
export const CHAT_ROOMS: readonly string[] = [DEFAULT_CHAT_ROOM];

export const CHAT_MAX_LENGTH = 2000;
export const CHAT_HISTORY_DEFAULT_LIMIT = 30;
export const CHAT_HISTORY_MAX_LIMIT = 50;
export const CHAT_MISSED_MAX = 100;

/** Max messages per user in the rate-limit window. */
export const CHAT_RATE_LIMIT = { max: 5, windowMs: 5_000 };

export const CHAT_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const CHAT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** Only images uploaded through POST /api/chat/media may be sent. */
export const CHAT_IMAGE_URL_PATTERN =
  /^\/uploads\/chat\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
