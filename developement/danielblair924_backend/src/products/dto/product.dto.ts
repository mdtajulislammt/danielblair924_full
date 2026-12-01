import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ProductCategory } from '../../generated/prisma/enums.js';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const toBoolean = ({ value }: { value: unknown }) =>
  value === true || value === 'true' || value === '1';

/** Uploaded via /api/admin/products/upload, or an absolute https URL. */
const IMAGE_PATH =
  /^(\/uploads\/[\w/-]+\.(jpg|jpeg|png|webp|gif)|https:\/\/\S+)$/i;
const IMAGE_MESSAGE = 'Images must be uploaded files or https URLs';

const cleanList = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value)
    ? (value as unknown[])
        .map((v) => (typeof v === 'string' ? v.trim() : v))
        .filter((v) => v !== '')
    : value;

export class CreateProductDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Title is required' })
  @MaxLength(120)
  title: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Price must have at most 2 decimal places' },
  )
  @Min(0, { message: 'Price cannot be negative' })
  @Max(100000)
  price: number;

  @IsOptional()
  @Matches(/^[A-Z]{3}$/, {
    message: 'Currency must be a 3-letter code such as GBP',
  })
  currency?: string;

  @IsEnum(ProductCategory)
  category: ProductCategory;

  /** Main image: at least one image is required. */
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'A product image is required' })
  @Matches(IMAGE_PATH, { message: IMAGE_MESSAGE })
  imageUrl: string;

  @IsOptional()
  @Transform(cleanList)
  @IsArray()
  @ArrayMaxSize(10)
  @Matches(IMAGE_PATH, { each: true, message: IMAGE_MESSAGE })
  galleryImages?: string[];

  @IsOptional()
  @Transform(cleanList)
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(12, { each: true })
  sizes?: string[];

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === ''
      ? undefined
      : trim({ value }),
  )
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    { message: 'External link must be an https URL' },
  )
  externalUrl?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;
}

export class UpdateProductDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Title cannot be empty' })
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Price must have at most 2 decimal places' },
  )
  @Min(0, { message: 'Price cannot be negative' })
  @Max(100000)
  price?: number;

  @IsOptional()
  @Matches(/^[A-Z]{3}$/, {
    message: 'Currency must be a 3-letter code such as GBP',
  })
  currency?: string;

  @IsOptional()
  @IsEnum(ProductCategory)
  category?: ProductCategory;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'A product image is required' })
  @Matches(IMAGE_PATH, { message: IMAGE_MESSAGE })
  imageUrl?: string;

  @IsOptional()
  @Transform(cleanList)
  @IsArray()
  @ArrayMaxSize(10)
  @Matches(IMAGE_PATH, { each: true, message: IMAGE_MESSAGE })
  galleryImages?: string[];

  @IsOptional()
  @Transform(cleanList)
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(12, { each: true })
  sizes?: string[];

  /** Send an empty string to remove the link. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === '' ? null : trim({ value }),
  )
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    { message: 'External link must be an https URL' },
  )
  externalUrl?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;
}

export class ProductQueryDto {
  @IsOptional()
  @IsEnum(ProductCategory)
  category?: ProductCategory;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  featured?: boolean;
}

export class AdminProductQueryDto {
  @IsOptional()
  @IsEnum(ProductCategory)
  category?: ProductCategory;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
