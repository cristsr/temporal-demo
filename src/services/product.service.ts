// src/services/product.service.ts - Correct Resilient Version
import { Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
import {
  Product,
  ProductDocument,
  InventoryLog,
  InventoryLogDocument,
} from "../entities/mongo";

@Injectable()
export class ProductService {
  private readonly logger = new Logger(ProductService.name);
  private mongoAvailable = false;
  private redis: Redis | null = null;
  private redisAvailable = false;
  private lastMongoError: string | null = null;
  private lastRedisError: string | null = null;

  // Local memory cache as 3rd level fallback
  private localCache = new Map<
    string,
    { data: any; timestamp: number; ttl: number }
  >();
  private readonly LOCAL_CACHE_TTL = 300000; // 5 minutes
  private readonly REDIS_TTL = 1800; // 30 minutes

  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(InventoryLog.name)
    private readonly inventoryLogModel: Model<InventoryLogDocument>,
    private readonly configService: ConfigService,
  ) {
    this.initializeConnections();
    this.setupHealthChecks();
  }

  private async initializeConnections() {
    // Initialize Redis connection
    try {
      this.redis = new Redis({
        host: this.configService.get("REDIS_HOST", "localhost"),
        port: this.configService.get("REDIS_PORT", 6379),
        password: this.configService.get("REDIS_PASSWORD"),
        retryStrategy: (times) =>
          times > 3 ? null : Math.min(times * 100, 3000),
        lazyConnect: true,
        enableOfflineQueue: false,
      });

      this.redis.on("connect", () => {
        this.redisAvailable = true;
        this.lastRedisError = null;
        this.logger.log("✅ Redis connected for ProductService");
      });

      this.redis.on("error", (error) => {
        this.redisAvailable = false;
        this.lastRedisError = error.message;
        this.logger.debug(`Redis error in ProductService: ${error.message}`);
      });

      await this.redis.connect().catch(() => {
        this.redis = null;
        this.redisAvailable = false;
      });
    } catch (error) {
      this.logger.warn("Failed to initialize Redis connection");
      this.redis = null;
      this.redisAvailable = false;
    }
  }

  private setupHealthChecks() {
    setInterval(() => {
      this.checkMongoConnection();
      this.checkRedisConnection();
      this.cleanLocalCache();
    }, 30000);
  }

  private async checkMongoConnection(): Promise<void> {
    try {
      if (this.productModel?.db?.readyState === 1) {
        await this.productModel.db.db.admin().ping();
        this.mongoAvailable = true;
        this.lastMongoError = null;
      } else {
        throw new Error("MongoDB not connected");
      }
    } catch (error) {
      this.mongoAvailable = false;
      this.lastMongoError = error.message;
    }
  }

  private async checkRedisConnection(): Promise<void> {
    if (!this.redis) return;

    try {
      await this.redis.ping();
      this.redisAvailable = true;
      this.lastRedisError = null;
    } catch (error) {
      this.redisAvailable = false;
      this.lastRedisError = error.message;
    }
  }

  private cleanLocalCache(): void {
    const now = Date.now();
    for (const [key, entry] of this.localCache.entries()) {
      if (now - entry.timestamp > entry.ttl) {
        this.localCache.delete(key);
      }
    }
  }

  private async saveToRedis(
    key: string,
    data: any,
    ttl: number = this.REDIS_TTL,
  ): Promise<void> {
    if (!this.redis || !this.redisAvailable) return;

    try {
      await this.redis.setex(`products:${key}`, ttl, JSON.stringify(data));
    } catch (error) {
      this.logger.debug(`Failed to save to Redis: ${error.message}`);
      this.redisAvailable = false;
    }
  }

  private async getFromRedis(key: string): Promise<any> {
    if (!this.redis || !this.redisAvailable) return null;

    try {
      const data = await this.redis.get(`products:${key}`);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      this.logger.debug(`Failed to get from Redis: ${error.message}`);
      this.redisAvailable = false;
      return null;
    }
  }

  private saveToLocalCache(key: string, data: any): void {
    this.localCache.set(key, {
      data,
      timestamp: Date.now(),
      ttl: this.LOCAL_CACHE_TTL,
    });
  }

  private getFromLocalCache(key: string): any {
    const entry = this.localCache.get(key);
    if (!entry) return null;

    if (Date.now() - entry.timestamp > entry.ttl) {
      this.localCache.delete(key);
      return null;
    }

    return entry.data;
  }

  private createServicesDownResponse(operation: string) {
    return {
      success: false,
      error: "All data sources are currently unavailable",
      message: `Unable to ${operation} - MongoDB, Redis, and local cache are down`,
      code: "ALL_SERVICES_DOWN",
      timestamp: new Date().toISOString(),
      availableServices: {
        mongodb: this.mongoAvailable,
        redis: this.redisAvailable,
        localCache: this.localCache.size > 0,
      },
    };
  }

  async findProducts(filter: {
    category?: string;
    search?: string;
    priceMin?: number;
    priceMax?: number;
    inStock?: boolean;
    limit?: number;
    skip?: number;
  }): Promise<{ products: Product[]; total: number }> {
    const cacheKey = `findProducts:${JSON.stringify(filter)}`;
    let source = "unknown";

    // 1. Try MongoDB first
    if (this.mongoAvailable) {
      try {
        const query: any = this.buildMongoQuery(filter);

        const [products, total] = await Promise.all([
          this.productModel
            .find(query)
            .skip(filter.skip || 0)
            .limit(filter.limit || 20)
            .sort({ createdAt: -1 })
            .lean()
            .exec(),
          this.productModel.countDocuments(query).exec(),
        ]);

        const result = { products: products as Product[], total };
        source = "mongodb";

        // Save to Redis and local cache for fallback
        this.saveToRedis(cacheKey, result);
        this.saveToLocalCache(cacheKey, result);

        this.logger.debug(
          `Products fetched from MongoDB: ${products.length} results`,
        );
        return result;
      } catch (error) {
        this.logger.error("MongoDB query failed:", error.message);
        this.mongoAvailable = false;
        this.lastMongoError = error.message;
      }
    }

    // 2. Try Redis fallback
    if (this.redisAvailable) {
      try {
        const cachedResult = await this.getFromRedis(cacheKey);
        if (cachedResult) {
          source = "redis";
          this.saveToLocalCache(cacheKey, cachedResult);
          this.logger.debug(
            `Products fetched from Redis cache: ${cachedResult.products.length} results`,
          );
          return cachedResult;
        }
      } catch (error) {
        this.logger.error("Redis query failed:", error.message);
        this.redisAvailable = false;
        this.lastRedisError = error.message;
      }
    }

    // 3. Try local cache
    const localCached = this.getFromLocalCache(cacheKey);
    if (localCached) {
      source = "local_cache";
      this.logger.debug(
        `Products fetched from local cache: ${localCached.products.length} results`,
      );
      return localCached;
    }

    // 4. All services down - return error response
    this.logger.error("All data sources unavailable for products query");
    throw new Error(
      JSON.stringify(this.createServicesDownResponse("fetch products")),
    );
  }

  private buildMongoQuery(filter: any): any {
    const query: any = {};

    if (filter.category) {
      query.category = filter.category;
    }

    if (filter.search) {
      query.$or = [
        { name: { $regex: filter.search, $options: "i" } },
        { description: { $regex: filter.search, $options: "i" } },
        { tags: { $in: [new RegExp(filter.search, "i")] } },
        { brand: { $regex: filter.search, $options: "i" } },
      ];
    }

    if (filter.priceMin !== undefined || filter.priceMax !== undefined) {
      query.price = {};
      if (filter.priceMin !== undefined) query.price.$gte = filter.priceMin;
      if (filter.priceMax !== undefined) query.price.$lte = filter.priceMax;
    }

    if (filter.inStock) {
      query.stockQuantity = { $gt: 0 };
      query.status = "active";
    }

    if (!query.status) {
      query.status = { $in: ["active"] };
    }

    return query;
  }

  async findProductById(id: string): Promise<Product | null> {
    const cacheKey = `product:${id}`;

    // 1. Try MongoDB first
    if (this.mongoAvailable) {
      try {
        const product = (await this.productModel
          .findById(id)
          .lean()
          .exec()) as Product;
        if (product) {
          this.saveToRedis(cacheKey, product);
          this.saveToLocalCache(cacheKey, product);
          this.logger.debug(`Product ${id} fetched from MongoDB`);
          return product;
        }
      } catch (error) {
        this.logger.error(`MongoDB findById failed for ${id}:`, error.message);
        this.mongoAvailable = false;
      }
    }

    // 2. Try Redis
    if (this.redisAvailable) {
      try {
        const cachedProduct = await this.getFromRedis(cacheKey);
        if (cachedProduct) {
          this.saveToLocalCache(cacheKey, cachedProduct);
          this.logger.debug(`Product ${id} fetched from Redis`);
          return cachedProduct;
        }
      } catch (error) {
        this.redisAvailable = false;
      }
    }

    // 3. Try local cache
    const localCached = this.getFromLocalCache(cacheKey);
    if (localCached) {
      this.logger.debug(`Product ${id} fetched from local cache`);
      return localCached;
    }

    // 4. All services down
    if (!this.mongoAvailable && !this.redisAvailable) {
      this.logger.error(`All services down - cannot find product ${id}`);
      throw new Error(
        JSON.stringify(this.createServicesDownResponse(`find product ${id}`)),
      );
    }

    return null;
  }

  async getPopularProducts(limit = 10): Promise<Product[]> {
    const cacheKey = `popular:${limit}`;

    // 1. Try MongoDB
    if (this.mongoAvailable) {
      try {
        const products = (await this.productModel
          .find({
            status: "active",
            stockQuantity: { $gt: 0 },
          })
          .sort({
            "rating.score": -1,
            "rating.reviews": -1,
            "flags.trending": -1,
          })
          .limit(limit)
          .lean()
          .exec()) as Product[];

        this.saveToRedis(cacheKey, products);
        this.saveToLocalCache(cacheKey, products);
        return products;
      } catch (error) {
        this.mongoAvailable = false;
      }
    }

    // 2. Try Redis
    if (this.redisAvailable) {
      const cached = await this.getFromRedis(cacheKey);
      if (cached) {
        this.saveToLocalCache(cacheKey, cached);
        return cached;
      }
    }

    // 3. Try local cache
    const localCached = this.getFromLocalCache(cacheKey);
    if (localCached) {
      return localCached;
    }

    // 4. All services down
    throw new Error(
      JSON.stringify(this.createServicesDownResponse("get popular products")),
    );
  }

  async checkAvailability(productId: string, quantity: number): Promise<any> {
    const cacheKey = `availability:${productId}:${quantity}`;

    // 1. Try MongoDB first
    if (this.mongoAvailable) {
      try {
        const product = await this.productModel
          .findById(productId)
          .lean()
          .exec();

        const result = this.buildAvailabilityResponse(
          product,
          quantity,
          "mongodb",
        );
        this.saveToRedis(cacheKey, result, 300); // Short TTL for availability
        this.saveToLocalCache(cacheKey, result);
        return result;
      } catch (error) {
        this.mongoAvailable = false;
      }
    }

    // 2. Try Redis
    if (this.redisAvailable) {
      const cached = await this.getFromRedis(cacheKey);
      if (cached) {
        this.saveToLocalCache(cacheKey, cached);
        return { ...cached, source: "redis_cache" };
      }
    }

    // 3. Try local cache
    const localCached = this.getFromLocalCache(cacheKey);
    if (localCached) {
      return { ...localCached, source: "local_cache" };
    }

    // 4. All services down
    return this.createServicesDownResponse(
      `check availability for product ${productId}`,
    );
  }

  private buildAvailabilityResponse(
    product: any,
    quantity: number,
    source: string,
  ) {
    if (!product) {
      return {
        available: false,
        reason: "Product not found",
        source,
      };
    }

    if (product.status !== "active") {
      return {
        available: false,
        reason: `Product is ${product.status}`,
        source,
      };
    }

    const availableStock =
      product.stockQuantity - (product.reservedQuantity || 0);

    return {
      available: availableStock >= quantity,
      availableQuantity: availableStock,
      requestedQuantity: quantity,
      productStatus: product.status,
      inStock: availableStock > 0,
      source,
    };
  }

  // Stock operations - these need real-time data, so less fallback
  async reserveStock(
    productId: string,
    quantity: number,
    orderId: string,
    expiresIn = 1800,
  ): Promise<any> {
    if (!this.mongoAvailable) {
      throw new Error(
        JSON.stringify({
          ...this.createServicesDownResponse(
            `reserve stock for product ${productId}`,
          ),
          code: "STOCK_OPERATION_UNAVAILABLE",
          message: "Stock operations require primary database connection",
        }),
      );
    }

    try {
      const session = await this.productModel.db.startSession();
      session.startTransaction();

      const product = await this.productModel
        .findById(productId)
        .session(session);
      if (!product) {
        throw new Error("Product not found");
      }

      const availableStock = product.stockQuantity - product.reservedQuantity;
      if (availableStock < quantity) {
        throw new Error(
          `Insufficient stock. Available: ${availableStock}, Requested: ${quantity}`,
        );
      }

      await this.productModel.updateOne(
        { _id: productId },
        { $inc: { reservedQuantity: quantity } },
        { session },
      );

      // Log the operation
      await this.inventoryLogModel.create(
        [
          {
            productId,
            action: "reservation",
            quantity,
            previousStock: availableStock,
            newStock: availableStock - quantity,
            previousReserved: product.reservedQuantity,
            newReserved: product.reservedQuantity + quantity,
            orderId,
            reason: "Stock reservation for order",
            auditInfo: {
              source: "system",
              correlationId: `reserve-${orderId}-${Date.now()}`,
            },
          },
        ],
        { session },
      );

      await session.commitTransaction();
      session.endSession();

      // Invalidate cache
      this.invalidateProductCache(productId);

      return {
        productId,
        quantityReserved: quantity,
        availableStock: availableStock - quantity,
        reservedUntil: new Date(Date.now() + expiresIn * 1000),
        orderId,
        source: "mongodb",
      };
    } catch (error) {
      this.logger.error("Stock reservation failed:", error.message);
      this.mongoAvailable = false;
      throw error;
    }
  }

  private invalidateProductCache(productId: string): void {
    // Remove from local cache
    this.localCache.delete(`product:${productId}`);

    // Remove from Redis
    if (this.redis && this.redisAvailable) {
      this.redis.del(`products:product:${productId}`).catch(() => {});
    }
  }

  // Simulate latency for chaos testing
  async simulateCatalogDelay(): Promise<void> {
    const delay = Math.floor(Math.random() * 2000) + 200;
    await new Promise((resolve) => setTimeout(resolve, delay));

    if (Math.random() < 0.03) {
      throw new Error("Product catalog service temporarily unavailable");
    }
  }

  getHealth() {
    return {
      mongodb: {
        available: this.mongoAvailable,
        lastError: this.lastMongoError,
      },
      redis: {
        available: this.redisAvailable,
        lastError: this.lastRedisError,
      },
      localCache: {
        size: this.localCache.size,
        available: true,
      },
      overallStatus: this.mongoAvailable
        ? "healthy"
        : this.redisAvailable
          ? "degraded"
          : this.localCache.size > 0
            ? "critical"
            : "down",
    };
  }

  isAvailable(): boolean {
    return (
      this.mongoAvailable || this.redisAvailable || this.localCache.size > 0
    );
  }
}
