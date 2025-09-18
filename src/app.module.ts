import { Module, MiddlewareConsumer, NestModule } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { MongooseModule } from "@nestjs/mongoose";
import { PrometheusModule } from "@willsoto/nestjs-prometheus";
import { WinstonModule } from "nest-winston";
import * as winston from "winston";

// Configuration
import { databaseConfig } from "./config/database.config";
import { cacheConfig } from "./config/cache.config";

// Entities
import {
  Customer,
  Order,
  OrderItem,
  InventoryReservation,
} from "./entities/postgres";
import {
  Product,
  ProductSchema,
  ProductCategory,
  ProductCategorySchema,
  InventoryLog,
  InventoryLogSchema,
} from "./entities/mongo";

// Services
import { OrderService, ProductService, MetricsService } from "./services";
import { TemporalService } from "./services/temporal.service";

// Controllers
import {
  OrderController,
  ProductController,
  SystemController,
  ActivityController,
  TemporalOrderController,
} from "./controllers";

// Interceptors
import { CacheInterceptor } from "./interceptors/cache.interceptor";
import { MetricsInterceptor } from "./interceptors/metrics.interceptor";
import { LoggingInterceptor } from "./interceptors/logging.interceptor";

// Middleware
import { LoggingMiddleware } from "./middleware/logging.middleware";

@Module({
  imports: [
    // Configuration
    ConfigModule.forRoot({
      isGlobal: true,
      load: [databaseConfig, cacheConfig],
      envFilePath: [".env.local", ".env"],
      expandVariables: true,
    }),

    // Winston Logger
    WinstonModule.forRoot({
      transports: [
        new winston.transports.Console({
          format: winston.format.combine(
            winston.format.timestamp(),
            winston.format.colorize(),
            winston.format.simple(),
          ),
        }),
      ],
    }),

    // Prometheus metrics
    PrometheusModule.register({
      path: "/metrics",
      defaultMetrics: {
        enabled: true,
        config: {
          prefix: "resilience_lab_",
        },
      },
    }),

    // PostgreSQL
    TypeOrmModule.forRootAsync({
      useFactory: (configService: ConfigService) => ({
        type: "postgres",
        host: configService.get("database.postgres.host"),
        port: configService.get("database.postgres.port"),
        username: configService.get("database.postgres.username"),
        password: configService.get("database.postgres.password"),
        database: configService.get("database.postgres.database"),
        entities: [Customer, Order, OrderItem, InventoryReservation],
        synchronize: process.env.NODE_ENV === "development",
        logging:
          process.env.NODE_ENV === "development"
            ? ["query", "error"]
            : ["error"],
        retryAttempts: 3,
        retryDelay: 3000,
        autoLoadEntities: true,
        keepConnectionAlive: true,
        extra: {
          max: 20,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000,
        },
      }),
      inject: [ConfigService],
    }),

    // MongoDB
    MongooseModule.forRootAsync({
      useFactory: (configService: ConfigService) => {
        const mongoConfig = configService.get("database.mongo");
        const uri = `mongodb://${mongoConfig.username}:${mongoConfig.password}@${mongoConfig.host}:${mongoConfig.port}/${mongoConfig.database}?authSource=admin`;

        return {
          uri,
          connectionFactory: (connection) => {
            connection.on("connected", () =>
              console.log("✅ MongoDB connected successfully"),
            );
            connection.on("error", (error) =>
              console.error("❌ MongoDB connection error:", error),
            );
            connection.on("disconnected", () =>
              console.log("📴 MongoDB disconnected"),
            );
            return connection;
          },
          retryAttempts: 3,
          retryDelay: 3000,
          useNewUrlParser: true,
          useUnifiedTopology: true,
          maxPoolSize: mongoConfig.maxPoolSize,
          minPoolSize: mongoConfig.minPoolSize,
          serverSelectionTimeoutMS: mongoConfig.serverSelectionTimeoutMS,
          socketTimeoutMS: mongoConfig.socketTimeoutMS,
          connectTimeoutMS: mongoConfig.connectTimeoutMS,
          ssl: mongoConfig.ssl,
          authSource: mongoConfig.authSource,
        };
      },
      inject: [ConfigService],
    }),

    // TypeORM Feature modules
    TypeOrmModule.forFeature([
      Customer,
      Order,
      OrderItem,
      InventoryReservation,
    ]),

    // Mongoose Feature modules
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: ProductCategory.name, schema: ProductCategorySchema },
      { name: InventoryLog.name, schema: InventoryLogSchema },
    ]),
  ],

  controllers: [
    OrderController,
    ProductController,
    SystemController,
    ActivityController,
    TemporalOrderController,
  ],

  providers: [
    // Services
    OrderService,
    ProductService,
    MetricsService,
    TemporalService,

    // Interceptors
    CacheInterceptor,
    MetricsInterceptor,
    LoggingInterceptor,
  ],

  exports: [
    OrderService,
    ProductService,
    MetricsService,
    TemporalService,
    CacheInterceptor,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(LoggingMiddleware).forRoutes("*");
  }
}
