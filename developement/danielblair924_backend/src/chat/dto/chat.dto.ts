import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CHAT_HISTORY_MAX_LIMIT, CHAT_MAX_LENGTH } from '../chat.constants.js';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const toBoolean = ({ value }: { value: unknown }) =>
  value === true || value === 'true' || value === '1';

export class JoinRoomDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  roomId?: string;

  /** Admin dashboards watch a room without counting as online. */
  @IsOptional()
  @IsBoolean()
  watch?: boolean;
}

export class SendMessageDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  roomId?: string;

  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(CHAT_MAX_LENGTH, {
    message: `Message must be ${CHAT_MAX_LENGTH} characters or fewer`,
  })
  content?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string;

  @IsOptional()
  @IsUUID()
  replyToId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  clientTempId?: string;
}

export class TypingDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  roomId?: string;

  @IsBoolean()
  isTyping: boolean;
}

export class DeleteMessageDto {
  @IsUUID()
  messageId: string;
}

export class ChatHistoryQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  roomId?: string;

  /** Return messages older than this message id (scrolling up). */
  @IsOptional()
  @IsUUID()
  cursor?: string;

  /** Return messages newer than this message id (catch-up after reconnect). */
  @IsOptional()
  @IsUUID()
  after?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(CHAT_HISTORY_MAX_LIMIT)
  limit?: number;
}

export class ReportMessageDto {
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(500)
  reason?: string;
}

export class AdminChatQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  roomId?: string;

  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  reportedOnly?: boolean;

  @IsOptional()
  @IsUUID()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(CHAT_HISTORY_MAX_LIMIT)
  limit?: number;
}
