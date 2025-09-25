import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PrometheusModule } from '@willsoto/nestjs-prometheus';

// Configuration
import { DatabaseConfig } from './config/database.config';
import { CacheConfig } from './config/cache.config';

// Common modules
import { CacheModule } from './common/cache/cache.module';
import { ResilienceModule } from './common/resilience/resilience.module';
import { ObservabilityModule } from './common/observability/observability.module';

// Business modules
import { OrdersModule } from './modules/orders/orders.module';
import { TemporalModule } from './modules/temporal/temporal.module';

// Controllers
import { HealthController } from './modules/orders/health.controller';
import { DashboardController } from './controllers/dashboard.controller';
import { MetricsController } from './controllers/metrics.controller';

// Gateways
import { DashboardGateway } from './gateways/dashboard.gateway';

// Entities
import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { Customer } from './entities/customer.entity';
import { Product } from './entities/product.entity';
import { InventoryReservation } from './entities/inventory-reservation.entity';

@Module({
  imports: [
    // Configuration
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),

    // Database
    TypeOrmModule.forRootAsync({
      useClass: DatabaseConfig,
    }),

    // Entities
    TypeOrmModule.forFeature([
      Order,
      OrderItem,
      Customer,
      Product,
      InventoryReservation,
    ]),

    // Metrics
    PrometheusModule.register({
      path: '/metrics',
      defaultMetrics: {
        enabled: true,
        config: {
          prefix: 'ecommerce_middleware_',
        },
      },
    }),

    // Common modules
    CacheModule.forRootAsync({
      useClass: CacheConfig,
    }),
    ResilienceModule,
    ObservabilityModule,

    // Business modules
    OrdersModule,
    TemporalModule,
  ],
  controllers: [HealthController, DashboardController, MetricsController],
  providers: [DashboardGateway],
})
export class AppModule {}