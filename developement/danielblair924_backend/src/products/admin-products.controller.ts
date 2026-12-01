import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile as UploadedFileDecorator,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { MediaService } from '../news/media.service.js';
import type { UploadedFile } from '../news/media.service.js';
import { ProductsService } from './products.service.js';
import {
  AdminProductQueryDto,
  CreateProductDto,
  UpdateProductDto,
} from './dto/product.dto.js';

/** Merchandise management for the admin dashboard. */
@Controller('admin/products')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPERADMIN')
export class AdminProductsController {
  constructor(
    private readonly productsService: ProductsService,
    private readonly mediaService: MediaService,
  ) {}

  @Get()
  list(@Query() query: AdminProductQueryDto) {
    return this.productsService.listAdmin(query);
  }

  /** POST /api/admin/products/upload (multipart "file", max 5MB) → { url } */
  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  async upload(@UploadedFileDecorator() file: UploadedFile) {
    if (!file) {
      throw new BadRequestException('File is required (field name: "file").');
    }
    const result = await this.mediaService.saveFile(file, 'products');
    return { status: 'success', data: { url: result.url } };
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.getAdmin(id);
  }

  @Post()
  create(@Body() dto: CreateProductDto) {
    return this.productsService.create(dto);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.productsService.update(id, dto);
  }

  @Patch(':id/toggle-active')
  toggleActive(@Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.toggleActive(id);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.remove(id);
  }
}
