import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Prisma } from '../generated/prisma/client.js';
import { ProductsService } from './products.service.js';
import { CreateProductDto, UpdateProductDto } from './dto/product.dto.js';

function product(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    title: 'First Mile Club Tee',
    description: 'Technical running tee',
    price: new Prisma.Decimal('25.00'),
    currency: 'GBP',
    category: 'APPAREL',
    imageUrl: '/uploads/products/tee.jpg',
    galleryImages: [
      '/uploads/products/tee-back.jpg',
      '/uploads/products/tee.jpg',
    ],
    sizes: ['S', 'M'],
    externalUrl: null,
    isActive: true,
    isFeatured: false,
    sortOrder: 0,
    createdAt: new Date('2026-12-01'),
    updatedAt: new Date('2026-12-01'),
    ...overrides,
  };
}

async function errorsFor(cls: any, payload: Record<string, unknown>) {
  const errors = await validate(plainToInstance(cls, payload));
  return errors.map((e) => e.property);
}

describe('ProductsService', () => {
  let prisma: any;
  let service: ProductsService;

  beforeEach(() => {
    prisma = {
      product: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };
    service = new ProductsService(prisma);
  });

  it('lists only active products for members, featured first', async () => {
    prisma.product.findMany.mockResolvedValue([product()]);

    const res = await service.listPublic({ category: 'APPAREL' as any });

    expect(prisma.product.findMany).toHaveBeenCalledWith({
      where: { isActive: true, category: 'APPAREL' },
      orderBy: [
        { isFeatured: 'desc' },
        { sortOrder: 'asc' },
        { createdAt: 'desc' },
      ],
    });
    expect(res.data[0]).toEqual(
      expect.objectContaining({
        price: 25,
        images: ['/uploads/products/tee.jpg', '/uploads/products/tee-back.jpg'],
      }),
    );
  });

  it('filters featured products', async () => {
    prisma.product.findMany.mockResolvedValue([]);
    await service.listPublic({ featured: true });
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true, isFeatured: true } }),
    );
  });

  it('hides inactive products from the member detail endpoint', async () => {
    prisma.product.findFirst.mockResolvedValue(null);
    await expect(service.getPublic('p1')).rejects.toThrow(NotFoundException);
    expect(prisma.product.findFirst).toHaveBeenCalledWith({
      where: { id: 'p1', isActive: true },
    });
  });

  it('paginates and searches the admin list', async () => {
    prisma.product.count.mockResolvedValue(21);
    prisma.product.findMany.mockResolvedValue([product()]);

    const res = await service.listAdmin({ search: 'tee', page: 2, limit: 10 });

    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 10 }),
    );
    expect(res.data.pagination).toEqual({
      totalItems: 21,
      currentPage: 2,
      totalPages: 3,
      itemsPerPage: 10,
    });
  });

  it('creates a product with GBP default and a 2-decimal price', async () => {
    prisma.product.create.mockImplementation(async ({ data }: any) =>
      product(data),
    );

    await service.create({
      title: 'Hoodie',
      price: 45.5,
      category: 'APPAREL' as any,
      imageUrl: '/uploads/products/hoodie.jpg',
    });

    const data = prisma.product.create.mock.calls[0][0].data;
    expect(data.currency).toBe('GBP');
    expect(data.price.toFixed(2)).toBe('45.50');
    expect(data.isActive).toBe(true);
  });

  it('toggles visibility', async () => {
    prisma.product.findUnique.mockResolvedValue(product({ isActive: true }));
    prisma.product.update.mockResolvedValue(product({ isActive: false }));

    const res = await service.toggleActive('p1');

    expect(prisma.product.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { isActive: false },
    });
    expect(res.data.isActive).toBe(false);
  });

  it('removes the external link when updated with null', async () => {
    prisma.product.findUnique.mockResolvedValue(
      product({ externalUrl: 'https://shop.example' }),
    );
    prisma.product.update.mockResolvedValue(product());

    await service.update('p1', { externalUrl: null });

    expect(prisma.product.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { externalUrl: null },
    });
  });

  it('404s when deleting an unknown product', async () => {
    prisma.product.findUnique.mockResolvedValue(null);
    await expect(service.remove('nope')).rejects.toThrow(NotFoundException);
    expect(prisma.product.delete).not.toHaveBeenCalled();
  });
});

describe('Product DTO validation', () => {
  const valid = {
    title: 'Club Tee',
    price: 25,
    category: 'APPAREL',
    imageUrl: '/uploads/products/tee.jpg',
  };

  it('accepts a minimal valid product', async () => {
    expect(await errorsFor(CreateProductDto, valid)).toEqual([]);
  });

  it('rejects a negative price and more than 2 decimals', async () => {
    expect(
      await errorsFor(CreateProductDto, { ...valid, price: -1 }),
    ).toContain('price');
    expect(
      await errorsFor(CreateProductDto, { ...valid, price: 9.999 }),
    ).toContain('price');
  });

  it('requires at least one image', async () => {
    expect(
      await errorsFor(CreateProductDto, { ...valid, imageUrl: '' }),
    ).toContain('imageUrl');
    const { imageUrl: _omit, ...withoutImage } = valid;
    expect(await errorsFor(CreateProductDto, withoutImage)).toContain(
      'imageUrl',
    );
  });

  it('only accepts uploaded or https images and https external links', async () => {
    expect(
      await errorsFor(CreateProductDto, {
        ...valid,
        imageUrl: 'javascript:alert(1)',
      }),
    ).toContain('imageUrl');
    expect(
      await errorsFor(CreateProductDto, {
        ...valid,
        galleryImages: ['http://insecure.example/a.jpg'],
      }),
    ).toContain('galleryImages');
    expect(
      await errorsFor(CreateProductDto, {
        ...valid,
        externalUrl: 'http://shop.example',
      }),
    ).toContain('externalUrl');
    expect(
      await errorsFor(CreateProductDto, {
        ...valid,
        externalUrl: 'https://shop.example/tee',
      }),
    ).toEqual([]);
  });

  it('rejects unknown categories', async () => {
    expect(
      await errorsFor(CreateProductDto, { ...valid, category: 'SHOES' }),
    ).toContain('category');
  });

  it('allows partial updates but not an empty title', async () => {
    expect(await errorsFor(UpdateProductDto, { price: 30 })).toEqual([]);
    expect(await errorsFor(UpdateProductDto, { title: '   ' })).toContain(
      'title',
    );
  });
});
