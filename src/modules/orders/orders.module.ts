import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { Order } from '../../entities/order.entity';
import { OrderItem } from '../../entities/order-item.entity';
import { Customer } from '../../entities/customer.entity';
import { Product } from '../../entities/product.entity';
import { InventoryReservation } from '../../entities/inventory-reservation.entity';
import { TemporalModule } from '../temporal/temporal.module';
import { ResilienceModule } from '../../common/resilience/resilience.module';
import { CacheModule } from '../../common/cache/cache.module';
import { ObservabilityModule } from '../../common/observability/observability.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Order,
      OrderItem,
      Customer,
      Product,
      InventoryReservation,
    ]),
    TemporalModule,
    ResilienceModule,
    CacheModule,
    ObservabilityModule,
  ],
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}