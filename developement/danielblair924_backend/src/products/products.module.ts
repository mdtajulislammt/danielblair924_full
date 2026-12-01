import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { NewsModule } from '../news/news.module.js';
import { ProductsService } from './products.service.js';
import { ProductsController } from './products.controller.js';
import { AdminProductsController } from './admin-products.controller.js';

@Module({
  imports: [PrismaModule, NewsModule],
  controllers: [ProductsController, AdminProductsController],
  providers: [ProductsService],
  exports: [ProductsService],
})
export class ProductsModule {}
