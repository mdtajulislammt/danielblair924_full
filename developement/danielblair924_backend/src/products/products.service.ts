import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Product } from '../generated/prisma/client.js';
import {
  AdminProductQueryDto,
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
} from './dto/product.dto.js';

export interface ProductView {
  id: string;
  title: string;
  description: string | null;
  /** Decimal(10,2) as a number, e.g. 25 or 24.99. */
  price: number;
  currency: string;
  category: string;
  imageUrl: string;
  galleryImages: string[];
  /** Main image first, then gallery images (no duplicates). */
  images: string[];
  sizes: string[];
  externalUrl: string | null;
  isActive: boolean;
  isFeatured: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

const DISPLAY_ORDER: Prisma.ProductOrderByWithRelationInput[] = [
  { isFeatured: 'desc' },
  { sortOrder: 'asc' },
  { createdAt: 'desc' },
];

/** Merchandise showcase. Display only: there is no cart, payment or checkout. */
@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  toView(product: Product): ProductView {
    return {
      id: product.id,
      title: product.title,
      description: product.description,
      price: Number(product.price.toFixed(2)),
      currency: product.currency,
      category: product.category,
      imageUrl: product.imageUrl,
      galleryImages: product.galleryImages,
      images: [...new Set([product.imageUrl, ...product.galleryImages])],
      sizes: product.sizes,
      externalUrl: product.externalUrl,
      isActive: product.isActive,
      isFeatured: product.isFeatured,
      sortOrder: product.sortOrder,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    };
  }

  /** Active products for members, featured first then by sort order. */
  async listPublic(query: ProductQueryDto) {
    const products = await this.prisma.product.findMany({
      where: {
        isActive: true,
        ...(query.category ? { category: query.category } : {}),
        ...(query.featured ? { isFeatured: true } : {}),
      },
      orderBy: DISPLAY_ORDER,
    });
    return {
      status: 'success' as const,
      data: products.map((p) => this.toView(p)),
    };
  }

  async getPublic(id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, isActive: true },
    });
    if (!product) throw new NotFoundException('Product not found');
    return { status: 'success' as const, data: this.toView(product) };
  }

  async listAdmin(query: AdminProductQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ProductWhereInput = {
      ...(query.category ? { category: query.category } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, products] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        orderBy: DISPLAY_ORDER,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      status: 'success' as const,
      data: {
        items: products.map((p) => this.toView(p)),
        pagination: {
          totalItems: total,
          currentPage: page,
          totalPages: Math.max(1, Math.ceil(total / limit)),
          itemsPerPage: limit,
        },
      },
    };
  }

  async getAdmin(id: string) {
    return {
      status: 'success' as const,
      data: this.toView(await this.findOrThrow(id)),
    };
  }

  async create(dto: CreateProductDto) {
    const product = await this.prisma.product.create({
      data: {
        title: dto.title,
        description: dto.description || null,
        price: new Prisma.Decimal(dto.price.toFixed(2)),
        currency: dto.currency ?? 'GBP',
        category: dto.category,
        imageUrl: dto.imageUrl,
        galleryImages: dto.galleryImages ?? [],
        sizes: dto.sizes ?? [],
        externalUrl: dto.externalUrl ?? null,
        isActive: dto.isActive ?? true,
        isFeatured: dto.isFeatured ?? false,
        sortOrder: dto.sortOrder ?? 0,
      },
    });
    return {
      status: 'success' as const,
      message: 'Product created',
      data: this.toView(product),
    };
  }

  async update(id: string, dto: UpdateProductDto) {
    await this.findOrThrow(id);
    const product = await this.prisma.product.update({
      where: { id },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.description !== undefined && {
          description: dto.description || null,
        }),
        ...(dto.price !== undefined && {
          price: new Prisma.Decimal(dto.price.toFixed(2)),
        }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.category !== undefined && { category: dto.category }),
        ...(dto.imageUrl !== undefined && { imageUrl: dto.imageUrl }),
        ...(dto.galleryImages !== undefined && {
          galleryImages: dto.galleryImages,
        }),
        ...(dto.sizes !== undefined && { sizes: dto.sizes }),
        ...(dto.externalUrl !== undefined && { externalUrl: dto.externalUrl }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        ...(dto.isFeatured !== undefined && { isFeatured: dto.isFeatured }),
        ...(dto.sortOrder !== undefined && { sortOrder: dto.sortOrder }),
      },
    });
    return {
      status: 'success' as const,
      message: 'Product updated',
      data: this.toView(product),
    };
  }

  async toggleActive(id: string) {
    const existing = await this.findOrThrow(id);
    const product = await this.prisma.product.update({
      where: { id },
      data: { isActive: !existing.isActive },
    });
    return {
      status: 'success' as const,
      message: product.isActive
        ? 'Product is now visible in the app'
        : 'Product hidden from the app',
      data: this.toView(product),
    };
  }

  async remove(id: string) {
    await this.findOrThrow(id);
    await this.prisma.product.delete({ where: { id } });
    return {
      status: 'success' as const,
      message: 'Product deleted',
      data: { id },
    };
  }

  private async findOrThrow(id: string): Promise<Product> {
    const product = await this.prisma.product.findUnique({ where: { id } });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }
}
