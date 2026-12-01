import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ProductsService } from './products.service.js';
import { ProductQueryDto } from './dto/product.dto.js';

/** Club Showcase for signed-in members (active products only). */
@Controller('products')
@UseGuards(JwtAuthGuard)
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  /** GET /api/products?category=APPAREL&featured=true */
  @Get()
  list(@Query() query: ProductQueryDto) {
    return this.productsService.listPublic(query);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.getPublic(id);
  }
}
