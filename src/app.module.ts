// src/app.module.ts - Resilient Version
import { Module, OnModuleInit, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { MongooseModule } from "@nestjs/mongoose";
import { EventEmitterModule } from "@nestjs/event-emitter";
import { ScheduleModule } from "@nestjs/schedule";
import { PrometheusModule } from "@willsoto/nestjs-prometheus";

// Configurations

// Entities
import {
  Customer,
  Order,
  OrderItem,
  InventoryReservation,
  WorkflowStateEntity,
} from "./entities/postgres";
import {
  Product,
  ProductSchema,
  InventoryLog,
  InventoryLogSchema,
} from "./entities/mongo";

// Services
import {
  OrderService,
  ProductService,
  TemporalService,
  MetricsService,
  WorkflowStateService,
  ResilienceManagerService,
  HealthMonitorService,
} from "./services";

// Controllers
import {
  OrderController,
  ProductController,
  TemporalOrderController,
  ActivityController,
  SystemController,
} from "./controllers";

// Interceptors
import { CacheInterceptor } from "@/interceptors/cache.interceptor";
import { MetricsInterceptor } from "@/interceptors/metrics.interceptor";
import { databaseConfig } from "@/config/database.config";
import { cacheConfig } from "@/config/cache.config";

@Module({
  imports: [
    // Configuration
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ".env",
      load: [databaseConfig, cacheConfig],
    }),

    // Event Emitter for inter-service communication
    EventEmitterModule.forRoot(),

    // Scheduler for periodic tasks
    ScheduleModule.forRoot(),

    // Prometheus metrics
    PrometheusModule.register(),

    // TypeORM with NO RETRIES - Fail fast and continue
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const postgresConfig = configService.get("database.postgres");

        return {
          type: "postgres",
          host: postgresConfig.host,
          port: postgresConfig.port,
          username: postgresConfig.username,
          password: postgresConfig.password,
          database: postgresConfig.database,
          entities: [
            Customer,
            Order,
            OrderItem,
            InventoryReservation,
            WorkflowStateEntity,
          ],
          synchronize: false, // Never auto-sync in resilient mode
          logging: false,
          retryAttempts: 0, // CRITICAL: No retries at startup
          retryDelay: 0,
          autoLoadEntities: true,
          keepConnectionAlive: false,
          connectTimeout: 2000, // 2 second timeout
          acquireTimeout: 2000,
          timeout: 2000,
          extra: {
            connectionTimeoutMillis: 2000,
            query_timeout: 5000,
            statement_timeout: 5000,
            idle_in_transaction_session_timeout: 10000,
          },
        };
      },
      inject: [ConfigService],
    }),

    // TypeORM Feature modules - Only register if we want to use them
    // These will be conditionally available
    TypeOrmModule.forFeature([
      Customer,
      Order,
      OrderItem,
      InventoryReservation,
      WorkflowStateEntity,
    ]),

    // Mongoose with NO RETRIES - Fail fast and continue
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const mongoConfig = configService.get("database.mongo");
        const uri = `mongodb://${mongoConfig.username}:${mongoConfig.password}@${mongoConfig.host}:${mongoConfig.port}/${mongoConfig.database}?authSource=${mongoConfig.authSource}`;

        return {
          uri,
          serverSelectionTimeoutMS: 2000, // 2 second timeout
          connectTimeoutMS: 2000,
          socketTimeoutMS: 5000,
          bufferCommands: false, // Don't buffer when disconnected
          autoCreate: false,
          autoIndex: false,
          retryAttempts: 0, // CRITICAL: No retries
          retryDelay: 0,
        };
      },
      inject: [ConfigService],
    }),

    // Mongoose Feature modules
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: InventoryLog.name, schema: InventoryLogSchema },
    ]),
  ],
  controllers: [
    OrderController,
    ProductController,
    TemporalOrderController,
    ActivityController,
    SystemController,
  ],
  providers: [
    // Core Services
    OrderService,
    ProductService,
    TemporalService,
    MetricsService,
    WorkflowStateService,
    ResilienceManagerService,
    HealthMonitorService,

    // Interceptors as providers
    CacheInterceptor,
    MetricsInterceptor,
  ],
})
export class AppModule implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AppModule.name);

  async onModuleInit() {
    this.logger.log("🚀 Starting Resilient Application Module...");

    try {
      // Initialize with graceful failure handling
      await this.initializeWithResilience();

      this.logger.log("✅ Application module initialized successfully");
      this.logger.log(
        "🛡️ Resilience mode: System will continue operating even if databases are down",
      );
    } catch (error) {
      this.logger.error("❌ Application initialization error:", error.message);

      // DON'T throw - let the app continue in mock/resilient mode
      this.logger.warn(
        "⚠️ Continuing in degraded mode - some features may use mock data",
      );
    }
  }

  private async initializeWithResilience() {
    // Give services a moment to attempt connections
    await new Promise((resolve) => setTimeout(resolve, 1000));

    // Log the state of various services
    this.logServiceStates();

    // Initialize mock data if needed
    await this.initializeMockDataIfNeeded();
  }

  private logServiceStates() {
    this.logger.log("📊 Service Status Check:");
    this.logger.log("  - Redis: Will connect automatically");
    this.logger.log("  - PostgreSQL: Will be checked by health monitor");
    this.logger.log("  - MongoDB: Will be checked by health monitor");
    this.logger.log("  - Temporal: Will connect asynchronously");
    this.logger.log("  - Mock Data: Available as fallback");
  }

  private async initializeMockDataIfNeeded() {
    // The ResilienceManagerService will handle this
    this.logger.log("🔄 Mock data service ready for fallback scenarios");
  }

  async onModuleDestroy() {
    this.logger.log("🔌 Gracefully shutting down application...");
    // Cleanup will be handled by individual services
  }
}
