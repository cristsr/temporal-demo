// src/services/order.service.ts - Correct Resilient Version
import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, DataSource } from "typeorm";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
import {
  Customer,
  Order,
  OrderItem,
  InventoryReservation,
} from "../entities/postgres";

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);
  private postgresAvailable = false;
  private redis: Redis | null = null;
  private redisAvailable = false;
  private lastPostgresError: string | null = null;
  private lastRedisError: string | null = null;

  // Local memory cache as 3rd level fallback
  private localCache = new Map<
    string,
    { data: any; timestamp: number; ttl: number }
  >();
  private readonly LOCAL_CACHE_TTL = 300000; // 5 minutes
  private readonly REDIS_TTL = 1800; // 30 minutes

  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectRepository(OrderItem)
    private readonly orderItemRepository: Repository<OrderItem>,
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    @InjectRepository(InventoryReservation)
    private readonly reservationRepository: Repository<InventoryReservation>,
    private readonly dataSource: DataSource,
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
        this.logger.log("✅ Redis connected for OrderService");
      });

      this.redis.on("error", (error) => {
        this.redisAvailable = false;
        this.lastRedisError = error.message;
        this.logger.debug(`Redis error in OrderService: ${error.message}`);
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
      this.checkPostgresConnection();
      this.checkRedisConnection();
      this.cleanLocalCache();
    }, 30000);
  }

  private async checkPostgresConnection(): Promise<void> {
    try {
      if (this.dataSource?.isInitialized) {
        await this.orderRepository.query("SELECT 1");
        this.postgresAvailable = true;
        this.lastPostgresError = null;
      } else {
        throw new Error("DataSource not initialized");
      }
    } catch (error) {
      this.postgresAvailable = false;
      this.lastPostgresError = error.message;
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
      await this.redis.setex(`orders:${key}`, ttl, JSON.stringify(data));
    } catch (error) {
      this.logger.debug(`Failed to save to Redis: ${error.message}`);
      this.redisAvailable = false;
    }
  }

  private async getFromRedis(key: string): Promise<any> {
    if (!this.redis || !this.redisAvailable) return null;

    try {
      const data = await this.redis.get(`orders:${key}`);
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
      message: `Unable to ${operation} - PostgreSQL, Redis, and local cache are down`,
      code: "ALL_SERVICES_DOWN",
      timestamp: new Date().toISOString(),
      availableServices: {
        postgresql: this.postgresAvailable,
        redis: this.redisAvailable,
        localCache: this.localCache.size > 0,
      },
    };
  }

  async createOrder(createOrderDto: {
    customerId: string;
    items: Array<{
      productId: string;
      quantity: number;
      unitPrice: number;
    }>;
    shippingAddress: any;
    paymentMethod: string;
    couponCode?: string;
    notes?: string;
  }): Promise<any> {
    // Order creation requires real-time database operations
    if (!this.postgresAvailable) {
      throw new Error(
        JSON.stringify({
          ...this.createServicesDownResponse(`create order`),
          code: "ORDER_CREATION_UNAVAILABLE",
          message: "Order creation requires primary database connection",
        }),
      );
    }

    try {
      const queryRunner = this.dataSource.createQueryRunner();
      await queryRunner.connect();
      await queryRunner.startTransaction();

      // Check customer exists
      const customer = await queryRunner.manager.findOne(Customer, {
        where: { id: createOrderDto.customerId },
      });

      if (!customer) {
        throw new Error("Customer not found");
      }

      // Create order
      const order = queryRunner.manager.create(Order, {
        customerId: createOrderDto.customerId,
        shippingAddress: createOrderDto.shippingAddress,
        paymentMethod: createOrderDto.paymentMethod as any,
        status: "pending",
        paymentStatus: "pending",
        totalAmount: 0,
        subtotalAmount: 0,
        taxAmount: 0,
        shippingAmount: 10.0,
        notes: {
          customer: createOrderDto.notes,
          internal: `Order created via API at ${new Date().toISOString()}`,
        },
      });

      const savedOrder = await queryRunner.manager.save(Order, order);

      // Create order items
      let subtotalAmount = 0;
      const orderItems: OrderItem[] = [];

      for (const itemDto of createOrderDto.items) {
        const totalPrice = itemDto.unitPrice * itemDto.quantity;
        subtotalAmount += totalPrice;

        const orderItem = queryRunner.manager.create(OrderItem, {
          orderId: savedOrder.id,
          productId: itemDto.productId,
          productName: `Product ${itemDto.productId}`,
          quantity: itemDto.quantity,
          unitPrice: itemDto.unitPrice,
          totalPrice,
          productSnapshot: {
            name: `Product ${itemDto.productId}`,
            description: "Product snapshot at order time",
            category: "unknown",
            brand: "unknown",
            images: [],
            attributes: {},
          },
        });

        orderItems.push(orderItem);
      }

      await queryRunner.manager.save(OrderItem, orderItems);

      // Calculate taxes and totals
      const taxAmount = subtotalAmount * 0.1;
      savedOrder.subtotalAmount = subtotalAmount;
      savedOrder.taxAmount = taxAmount;
      savedOrder.totalAmount =
        subtotalAmount + taxAmount + savedOrder.shippingAmount;

      await queryRunner.manager.save(Order, savedOrder);
      await queryRunner.commitTransaction();

      // Load complete order
      const completeOrder = await this.orderRepository.findOne({
        where: { id: savedOrder.id },
        relations: ["customer", "items"],
      });

      // Cache the order for future reads
      this.saveToRedis(`order:${savedOrder.id}`, completeOrder);
      this.saveToLocalCache(`order:${savedOrder.id}`, completeOrder);

      return completeOrder;
    } catch (error) {
      this.logger.error("Error creating order:", error.message);
      this.postgresAvailable = false;
      throw error;
    }
  }

  async findOrderById(id: string): Promise<Order | null> {
    const cacheKey = `order:${id}`;

    // 1. Try PostgreSQL first
    if (this.postgresAvailable) {
      try {
        const order = await this.orderRepository.findOne({
          where: { id },
          relations: ["customer", "items"],
        });

        if (order) {
          this.saveToRedis(cacheKey, order);
          this.saveToLocalCache(cacheKey, order);
          this.logger.debug(`Order ${id} fetched from PostgreSQL`);
          return order;
        }
      } catch (error) {
        this.logger.error(
          `PostgreSQL findById failed for ${id}:`,
          error.message,
        );
        this.postgresAvailable = false;
      }
    }

    // 2. Try Redis
    if (this.redisAvailable) {
      try {
        const cachedOrder = await this.getFromRedis(cacheKey);
        if (cachedOrder) {
          // src/services/order.service.ts - Part 2 (Continuation)

          this.saveToLocalCache(cacheKey, cachedOrder);
          this.logger.debug(`Order ${id} fetched from Redis`);
          return cachedOrder;
        }
      } catch (error) {
        this.redisAvailable = false;
      }
    }

    // 3. Try local cache
    const localCached = this.getFromLocalCache(cacheKey);
    if (localCached) {
      this.logger.debug(`Order ${id} fetched from local cache`);
      return localCached;
    }

    // 4. All services down
    if (!this.postgresAvailable && !this.redisAvailable) {
      this.logger.error(`All services down - cannot find order ${id}`);
      throw new Error(
        JSON.stringify(this.createServicesDownResponse(`find order ${id}`)),
      );
    }

    return null;
  }

  async updateOrderStatus(
    id: string,
    status: Order["status"],
    reason?: string,
    metadata?: any,
  ): Promise<Order> {
    // Status updates require real-time database
    if (!this.postgresAvailable) {
      throw new Error(
        JSON.stringify({
          ...this.createServicesDownResponse(`update order ${id} status`),
          code: "ORDER_UPDATE_UNAVAILABLE",
          message: "Order updates require primary database connection",
        }),
      );
    }

    try {
      const order = await this.findOrderById(id);
      if (!order) {
        throw new Error("Order not found");
      }

      // Validate status transition
      this.validateStatusTransition(order.status, status);

      await this.orderRepository.update(id, {
        status,
        metadata: {
          ...order.metadata,
          statusHistory: [
            ...(order.metadata?.statusHistory || []),
            {
              from: order.status,
              to: status,
              reason,
              timestamp: new Date().toISOString(),
              ...metadata,
            },
          ],
        },
      });

      const updatedOrder = await this.findOrderById(id);

      // Invalidate cache
      this.invalidateOrderCache(id);

      return updatedOrder!;
    } catch (error) {
      this.logger.error(`Error updating order status ${id}:`, error.message);
      this.postgresAvailable = false;
      throw error;
    }
  }

  private validateStatusTransition(
    currentStatus: string,
    newStatus: string,
  ): void {
    const validTransitions: Record<string, string[]> = {
      pending: ["processing", "cancelled"],
      processing: ["confirmed", "failed", "cancelled"],
      confirmed: ["shipped", "cancelled"],
      shipped: ["delivered"],
      delivered: [],
      cancelled: [],
      failed: ["pending"],
    };

    const allowedTransitions = validTransitions[currentStatus] || [];
    if (!allowedTransitions.includes(newStatus)) {
      throw new Error(
        `Invalid status transition from ${currentStatus} to ${newStatus}`,
      );
    }
  }

  async findOrdersByCustomer(
    customerId: string,
    limit = 20,
    page = 1,
    status?: string,
  ): Promise<{ orders: Order[]; total: number }> {
    const cacheKey = `customer_orders:${customerId}:${limit}:${page}:${status || "all"}`;

    // 1. Try PostgreSQL first
    if (this.postgresAvailable) {
      try {
        const queryBuilder = this.orderRepository
          .createQueryBuilder("order")
          .leftJoinAndSelect("order.items", "items")
          .where("order.customerId = :customerId", { customerId });

        if (status) {
          queryBuilder.andWhere("order.status = :status", { status });
        }

        const [orders, total] = await queryBuilder
          .orderBy("order.createdAt", "DESC")
          .skip((page - 1) * limit)
          .take(limit)
          .getManyAndCount();

        const result = { orders, total };
        this.saveToRedis(cacheKey, result);
        this.saveToLocalCache(cacheKey, result);

        return result;
      } catch (error) {
        this.logger.error(
          "PostgreSQL customer orders query failed:",
          error.message,
        );
        this.postgresAvailable = false;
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
      JSON.stringify(
        this.createServicesDownResponse(
          `find orders for customer ${customerId}`,
        ),
      ),
    );
  }

  async cancelOrder(
    id: string,
    reason: string,
    refundRequested = false,
  ): Promise<any> {
    // Cancellation requires real-time database operations
    if (!this.postgresAvailable) {
      throw new Error(
        JSON.stringify({
          ...this.createServicesDownResponse(`cancel order ${id}`),
          code: "ORDER_CANCELLATION_UNAVAILABLE",
          message: "Order cancellation requires primary database connection",
        }),
      );
    }

    try {
      const order = await this.findOrderById(id);
      if (!order) {
        throw new Error("Order not found");
      }

      if (!order.canBeCancelled) {
        throw new Error("Order cannot be cancelled in its current status");
      }

      const queryRunner = this.dataSource.createQueryRunner();
      await queryRunner.connect();
      await queryRunner.startTransaction();

      // Update order status
      await queryRunner.manager.update(Order, id, {
        status: "cancelled",
        metadata: {
          ...order.metadata,
          cancellation: {
            reason,
            refundRequested,
            timestamp: new Date().toISOString(),
            refundStatus: refundRequested ? "pending" : "not_requested",
          },
        },
      } as any);

      // Release inventory reservations
      const reservations = await queryRunner.manager.find(
        InventoryReservation,
        {
          where: { orderId: id, status: "reserved" },
        },
      );

      for (const reservation of reservations) {
        await queryRunner.manager.update(InventoryReservation, reservation.id, {
          status: "released",
          reason: `Order cancelled: ${reason}`,
        });
      }

      await queryRunner.commitTransaction();

      // Invalidate cache
      this.invalidateOrderCache(id);

      return {
        orderId: id,
        status: "cancelled",
        reason,
        refundRequested,
        reservationsReleased: reservations.length,
      };
    } catch (error) {
      this.logger.error(`Error cancelling order ${id}:`, error.message);
      this.postgresAvailable = false;
      throw error;
    }
  }

  async getOrderTimeline(id: string): Promise<any[]> {
    const cacheKey = `timeline:${id}`;

    // 1. Try PostgreSQL first
    if (this.postgresAvailable) {
      try {
        const order = await this.findOrderById(id);
        if (!order) {
          throw new Error("Order not found");
        }

        const timeline = this.buildOrderTimeline(order);
        this.saveToRedis(cacheKey, timeline);
        this.saveToLocalCache(cacheKey, timeline);

        return timeline;
      } catch (error) {
        this.logger.error(`Error getting order timeline ${id}:`, error.message);
        this.postgresAvailable = false;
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
      JSON.stringify(
        this.createServicesDownResponse(`get timeline for order ${id}`),
      ),
    );
  }

  private buildOrderTimeline(order: any): any[] {
    const timeline = [
      {
        event: "order_created",
        timestamp: order.createdAt,
        status: "pending",
        description: "Order was created",
      },
    ];

    if (order.metadata?.statusHistory) {
      order.metadata.statusHistory.forEach((entry: any) => {
        timeline.push({
          event: "status_change",
          timestamp: new Date(entry.timestamp),
          status: entry.to,
          description: `Status changed from ${entry.from} to ${entry.to}`,
          reason: entry?.reason,
        } as any);
      });
    }

    return timeline.sort(
      (a, b) => a.timestamp.getTime() - b.timestamp.getTime(),
    );
  }

  async getOrderStatistics(customerId?: string): Promise<any> {
    const cacheKey = `stats:${customerId || "all"}`;

    // 1. Try PostgreSQL first
    if (this.postgresAvailable) {
      try {
        const queryBuilder = this.orderRepository.createQueryBuilder("order");

        if (customerId) {
          queryBuilder.where("order.customerId = :customerId", { customerId });
        }

        const [orders, totalCount] = await queryBuilder.getManyAndCount();

        const stats = this.calculateOrderStatistics(orders, totalCount);
        this.saveToRedis(cacheKey, stats);
        this.saveToLocalCache(cacheKey, stats);

        return stats;
      } catch (error) {
        this.logger.error("Error getting order statistics:", error.message);
        this.postgresAvailable = false;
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
      JSON.stringify(this.createServicesDownResponse("get order statistics")),
    );
  }

  private calculateOrderStatistics(orders: any[], totalCount: number): any {
    const statusCounts = orders.reduce(
      (acc, order) => {
        acc[order.status] = (acc[order.status] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    );

    const totalRevenue = orders
      .filter((order) => order.status === "delivered")
      .reduce((sum, order) => sum + Number(order.totalAmount), 0);

    return {
      totalOrders: totalCount,
      statusBreakdown: statusCounts,
      totalRevenue,
      averageOrderValue: totalCount > 0 ? totalRevenue / totalCount : 0,
    };
  }

  private invalidateOrderCache(orderId: string): void {
    // Remove from local cache
    const keysToRemove = [];
    for (const key of this.localCache.keys()) {
      if (key.includes(orderId)) {
        keysToRemove.push(key);
      }
    }

    keysToRemove.forEach((key) => this.localCache.delete(key));

    // Remove from Redis
    if (this.redis && this.redisAvailable) {
      this.redis.del(`orders:order:${orderId}`).catch(() => {});
    }
  }

  // Simulate latency for chaos testing
  async simulateOrderProcessingDelay(): Promise<void> {
    const delay = Math.floor(Math.random() * 3000) + 500;
    await new Promise((resolve) => setTimeout(resolve, delay));

    if (Math.random() < 0.05) {
      throw new Error("Order processing service temporarily unavailable");
    }
  }

  getHealth() {
    return {
      postgresql: {
        available: this.postgresAvailable,
        lastError: this.lastPostgresError,
      },
      redis: {
        available: this.redisAvailable,
        lastError: this.lastRedisError,
      },
      localCache: {
        size: this.localCache.size,
        available: true,
      },
      overallStatus: this.postgresAvailable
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
      this.postgresAvailable || this.redisAvailable || this.localCache.size > 0
    );
  }
}
