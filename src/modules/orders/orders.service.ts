import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, In } from "typeorm";
import { Order, OrderStatus } from "../../entities/order.entity";
import { OrderItem } from "../../entities/order-item.entity";
import { Customer } from "../../entities/customer.entity";
import { Product } from "../../entities/product.entity";
import { WorkflowService } from "../temporal/workflow.service";
import { CacheService } from "../../common/cache/cache.service";
import { MetricsService } from "../../common/observability/metrics.service";
import { TracingService } from "../../common/observability/tracing.service";
import { ResilienceService } from "../../common/resilience/resilience.service";

export interface CreateOrderRequest {
  customerId: number;
  items: Array<{
    productId: number;
    quantity: number;
  }>;
  shippingAddress?: string;
  metadata?: Record<string, any>;
}

export interface CreateOrderResponse {
  orderId: number;
  workflowId: string;
  runId: string;
  status: OrderStatus;
  totalAmount: number;
  estimatedCompletion: Date;
}

export interface OrderStatusResponse {
  orderId: number;
  status: OrderStatus;
  workflowId: string;
  workflowStatus: string;
  totalAmount: number;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    productId: number;
    productName: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
  workflowState?: any;
  timeline?: Array<{
    step: string;
    status: string;
    timestamp?: Date;
    error?: string;
  }>;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectRepository(OrderItem)
    private readonly orderItemRepository: Repository<OrderItem>,
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    private readonly workflowService: WorkflowService,
    private readonly cacheService: CacheService,
    private readonly metricsService: MetricsService,
    private readonly tracingService: TracingService,
    private readonly resilienceService: ResilienceService,
  ) {}

  /**
   * Create a new order and start workflow processing
   */
  async createOrder(request: CreateOrderRequest): Promise<CreateOrderResponse> {
    return this.tracingService.trace(
      "OrdersService.createOrder",
      async (span) => {
        this.logger.log(`Creating order for customer ${request.customerId} with items: ${JSON.stringify(request.items)}`);

        span.setTag("customer.id", request.customerId);
        span.setTag("items.count", request.items.length);

        // Validate customer exists
        const customer = await this.validateCustomer(request.customerId, span);

        // Validate and get products with pricing
        const { products, totalAmount } = await this.validateAndPriceItems(
          request.items,
          span,
        );

        // Create order in database
        const order = await this.createOrderRecord(
          request,
          customer,
          totalAmount,
          span,
        );

        // Create order items
        await this.createOrderItems(order, products, request.items, span);

        // Start Temporal workflow
        const { workflowId, runId } = await this.startOrderWorkflow(
          order,
          request,
          span,
        );

        // Update order with workflow information
        order.workflow_id = workflowId;
        order.workflow_run_id = runId;
        await this.orderRepository.save(order);

        // Record metrics
        this.metricsService.recordOrder(order.status, totalAmount);
        this.metricsService.recordWorkflowStart("orderProcessingWorkflow");

        const response: CreateOrderResponse = {
          orderId: order.id,
          workflowId,
          runId,
          status: order.status,
          totalAmount,
          estimatedCompletion: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes
        };

        this.logger.log(
          `Order ${order.id} created successfully with workflow ${workflowId}`,
        );
        return response;
      },
    );
  }

  /**
   * Get order status and workflow information
   */
  async getOrderStatus(orderId: number): Promise<OrderStatusResponse> {
    return this.tracingService.trace(
      "OrdersService.getOrderStatus",
      async (span) => {
        span.setTag("order.id", orderId);

        // Try to get from cache first
        const cacheKey = `order:${orderId}:status`;
        const cachedStatus = await this.cacheService.get(
          cacheKey,
          async () => {
            return this.fetchOrderStatusFromDatabase(orderId, span);
          },
          { domain: "orders", ttlSeconds: 30 }, // Cache for 30 seconds
        );

        return cachedStatus;
      },
    );
  }

  /**
   * Cancel an order
   */
  async cancelOrder(orderId: number, reason: string): Promise<void> {
    return this.tracingService.trace(
      "OrdersService.cancelOrder",
      async (span) => {
        span.setTag("order.id", orderId);
        span.setTag("cancellation.reason", reason);

        const order = await this.orderRepository.findOne({
          where: { id: orderId },
        });
        if (!order) {
          throw new NotFoundException(`Order ${orderId} not found`);
        }

        if (!order.workflow_id) {
          throw new BadRequestException(
            "Order does not have an active workflow",
          );
        }

        // Send cancellation signal to workflow
        await this.workflowService.cancelOrderProcessing(
          order.workflow_id,
          reason,
        );

        // Update order status
        order.status = OrderStatus.CANCELLED;
        await this.orderRepository.save(order);

        // Invalidate cache
        await this.cacheService.invalidateKey(`order:${orderId}:status`);

        this.logger.log(`Order ${orderId} cancellation requested: ${reason}`);
      },
    );
  }

  /**
   * Update shipping address for an order
   */
  async updateShippingAddress(
    orderId: number,
    newAddress: string,
  ): Promise<void> {
    return this.tracingService.trace(
      "OrdersService.updateShippingAddress",
      async (span) => {
        span.setTag("order.id", orderId);

        const order = await this.orderRepository.findOne({
          where: { id: orderId },
        });
        if (!order) {
          throw new NotFoundException(`Order ${orderId} not found`);
        }

        if (!order.workflow_id) {
          throw new BadRequestException(
            "Order does not have an active workflow",
          );
        }

        // Send update signal to workflow
        await this.workflowService.updateShippingAddress(
          order.workflow_id,
          newAddress,
        );

        // Update order record
        order.shipping_address = newAddress;
        await this.orderRepository.save(order);

        // Invalidate cache
        await this.cacheService.invalidateKey(`order:${orderId}:status`);

        this.logger.log(`Shipping address updated for order ${orderId}`);
      },
    );
  }

  /**
   * List orders with filtering and pagination
   */
  async listOrders(options: {
    customerId?: number;
    status?: OrderStatus;
    limit?: number;
    offset?: number;
  }): Promise<{
    orders: OrderStatusResponse[];
    total: number;
    hasMore: boolean;
  }> {
    return this.tracingService.trace(
      "OrdersService.listOrders",
      async (span) => {
        const { customerId, status, limit = 20, offset = 0 } = options;

        span.setTag("query.customerId", customerId);
        span.setTag("query.status", status);
        span.setTag("query.limit", limit);
        span.setTag("query.offset", offset);

        const queryBuilder = this.orderRepository
          .createQueryBuilder("order")
          .leftJoinAndSelect("order.items", "items")
          .leftJoinAndSelect("items.product", "product")
          .leftJoinAndSelect("order.customer", "customer");

        if (customerId) {
          queryBuilder.andWhere("order.customer_id = :customerId", {
            customerId,
          });
        }

        if (status) {
          queryBuilder.andWhere("order.status = :status", { status });
        }

        const [orders, total] = await queryBuilder
          .orderBy("order.created_at", "DESC")
          .skip(offset)
          .take(limit)
          .getManyAndCount();

        const orderResponses = await Promise.all(
          orders.map((order) => this.mapOrderToResponse(order, span)),
        );

        return {
          orders: orderResponses,
          total,
          hasMore: offset + limit < total,
        };
      },
    );
  }

  /**
   * Get order workflow history
   */
  async getOrderHistory(orderId: number): Promise<any[]> {
    return this.tracingService.trace(
      "OrdersService.getOrderHistory",
      async (span) => {
        span.setTag("order.id", orderId);

        const order = await this.orderRepository.findOne({
          where: { id: orderId },
        });
        if (!order) {
          throw new NotFoundException(`Order ${orderId} not found`);
        }

        if (!order.workflow_id) {
          return [];
        }

        return this.workflowService.getOrderWorkflowHistory(order.workflow_id);
      },
    );
  }

  /**
   * Validate customer exists
   */
  private async validateCustomer(
    customerId: number,
    span: any,
  ): Promise<Customer> {
    const childSpan = this.tracingService.startChildSpan(
      span,
      "validateCustomer",
    );

    try {
      // Check cache first to avoid repeated DB calls
      const cacheKey = `customer:${customerId}`;
      const customer = await this.cacheService.get(
        cacheKey,
        async () => {
          return this.resilienceService.execute(
            async () => {
              this.logger.debug(`Querying database for customer ${customerId}`);
              return this.customerRepository.findOne({ where: { id: customerId } });
            },
            {
              name: "validate_customer",
              circuitBreaker: { timeout: 10000, errorThresholdPercentage: 50 },
              retry: { maxAttempts: 2 },
              timeout: { timeoutMs: 8000 },
            },
          );
        },
        { domain: "customers", ttlSeconds: 300 }, // Cache for 5 minutes
      );

      if (!customer) {
        throw new NotFoundException(`Customer ${customerId} not found`);
      }

      childSpan.setTag("customer.email", customer.email);
      return customer;
    } finally {
      childSpan.finish();
    }
  }

  /**
   * Validate items and calculate pricing
   */
  private async validateAndPriceItems(
    items: Array<{ productId: number; quantity: number }>,
    span: any,
  ): Promise<{ products: Product[]; totalAmount: number }> {
    const childSpan = this.tracingService.startChildSpan(
      span,
      "validateAndPriceItems",
    );

    try {
      const productIds = items.map((item) => item.productId);
      // Remove duplicates but keep track of original request
      const uniqueProductIds = [...new Set(productIds)];

      this.logger.debug(`Fetching products with IDs: ${productIds.join(", ")} (unique: ${uniqueProductIds.join(", ")})`);

      const products = await this.resilienceService.execute(
        async () => {
          // Use findBy instead of findByIds to avoid TypeORM issues with arrays
          const bulkResult = await this.productRepository.findBy({
            id: In(uniqueProductIds)
          });

          this.logger.debug(`findBy query returned ${bulkResult.length} products for IDs: ${uniqueProductIds.join(", ")}`);
          this.logger.debug(`Found product IDs: ${bulkResult.map(p => p.id).join(", ")}`);

          if (bulkResult.length !== uniqueProductIds.length) {
            this.logger.warn(`Bulk query returned ${bulkResult.length} products, expected ${uniqueProductIds.length}. Trying individual queries.`);

            // Try individual queries to identify specific missing products
            const individualResults = [];
            for (const productId of uniqueProductIds) {
              const product = await this.productRepository.findOne({ where: { id: productId } });
              if (product) {
                individualResults.push(product);
                this.logger.debug(`Individual query found product ${productId}: ${product.name}`);
              } else {
                this.logger.error(`Product ${productId} not found in database`);
              }
            }
            return individualResults;
          }
          return bulkResult;
        },
        {
          name: "fetch_products",
          circuitBreaker: { timeout: 8000 },
          timeout: { timeoutMs: 6000 },
        },
      );

      this.logger.debug(`Found ${products.length} products: ${products.map(p => `${p.id}:${p.name}`).join(", ")}`);

      if (products.length !== uniqueProductIds.length) {
        const foundIds = products.map((p) => p.id);
        const missingIds = uniqueProductIds.filter((id) => !foundIds.includes(id));
        this.logger.error(`Product validation failed. Requested unique: [${uniqueProductIds.join(", ")}], Found: [${foundIds.join(", ")}], Missing: [${missingIds.join(", ")}]`);
        throw new BadRequestException(
          `Products not found: ${missingIds.join(", ")}`,
        );
      }

      let totalAmount = 0;
      for (const item of items) {
        const product: Product = products.find((p) => p.id === item.productId)!;
        console.log(product);
        if (product?.stock_quantity < item.quantity) {
          throw new BadRequestException(
            `Insufficient stock for product ${product.name}. Available: ${product?.stock_quantity}, Requested: ${item.quantity}`,
          );
        }

        totalAmount += product?.price * item.quantity;
      }

      childSpan.setTag("total.amount", totalAmount);
      childSpan.setTag("products.count", products.length);

      return { products, totalAmount };
    } finally {
      childSpan.finish();
    }
  }

  /**
   * Create order record in database
   */
  private async createOrderRecord(
    request: CreateOrderRequest,
    customer: Customer,
    totalAmount: number,
    span: any,
  ): Promise<Order> {
    const childSpan = this.tracingService.startChildSpan(
      span,
      "createOrderRecord",
    );

    try {
      const order = this.orderRepository.create({
        customer_id: customer.id,
        customer,
        status: OrderStatus.PENDING,
        total_amount: totalAmount,
        shipping_address: request.shippingAddress,
        metadata: request.metadata,
      });

      return await this.orderRepository.save(order);
    } finally {
      childSpan.finish();
    }
  }

  /**
   * Create order items
   */
  private async createOrderItems(
    order: Order,
    products: Product[],
    items: Array<{ productId: number; quantity: number }>,
    span: any,
  ): Promise<void> {
    const childSpan = this.tracingService.startChildSpan(
      span,
      "createOrderItems",
    );

    try {
      const orderItems = items.map((item) => {
        const product = products.find((p) => p.id === item.productId);
        if (!product) {
          throw new Error(`Product with ID ${item.productId} not found`);
        }
        const totalPrice = product.price * item.quantity;

        return this.orderItemRepository.create({
          order_id: order.id,
          product_id: product.id,
          quantity: item.quantity,
          unit_price: product.price,
          total_price: totalPrice,
          order,
          product,
        });
      });

      await this.orderItemRepository.save(orderItems);
    } finally {
      childSpan.finish();
    }
  }

  /**
   * Start Temporal workflow for order processing
   */
  private async startOrderWorkflow(
    order: Order,
    request: CreateOrderRequest,
    span: any,
  ): Promise<{ workflowId: string; runId: string }> {
    const childSpan = this.tracingService.startChildSpan(
      span,
      "startOrderWorkflow",
    );

    try {
      const workflowInput = {
        orderId: order.id,
        customerId: order.customer_id,
        items: request.items.map((item) => {
          const product = order.items?.find(
            (oi) => oi.product_id === item.productId,
          );
          return {
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: product?.unit_price || 0,
          };
        }),
        totalAmount: order.total_amount,
        shippingAddress: order.shipping_address,
        metadata: order.metadata,
      };

      return await this.workflowService.startOrderProcessing(workflowInput);
    } finally {
      childSpan.finish();
    }
  }

  /**
   * Fetch order status from database (used in cache)
   */
  private async fetchOrderStatusFromDatabase(
    orderId: number,
    span: any,
  ): Promise<OrderStatusResponse> {
    const order = await this.orderRepository.findOne({
      where: { id: orderId },
      relations: ["items", "items.product", "customer"],
    });

    if (!order) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }

    return this.mapOrderToResponse(order, span);
  }

  /**
   * Map order entity to response format
   */
  private async mapOrderToResponse(
    order: Order,
    span: any,
  ): Promise<OrderStatusResponse> {
    let workflowStatus = "unknown";
    let workflowState: any = null;
    let timeline: any[] = [];

    if (order.workflow_id) {
      try {
        const workflowInfo = await this.workflowService.getOrderWorkflowStatus(
          order.workflow_id,
        );
        workflowStatus = workflowInfo.status;

        // Get workflow state if running
        if (workflowStatus === "RUNNING") {
          workflowState = await this.workflowService.getOrderState(
            order.workflow_id,
          );

          if (workflowState?.steps) {
            timeline = Object.entries(workflowState.steps).map(
              ([step, info]: [string, any]) => ({
                step,
                status: info.status,
                timestamp: info.timestamp
                  ? new Date(info.timestamp)
                  : undefined,
                error: info.error,
              }),
            );
          }
        }
      } catch (error) {
        this.logger.warn(
          `Failed to get workflow status for order ${order.id}: ${error.message}`,
        );
      }
    }

    return {
      orderId: order.id,
      status: order.status,
      workflowId: order.workflow_id || "",
      workflowStatus,
      totalAmount: order.total_amount,
      createdAt: order.created_at,
      updatedAt: order.updated_at,
      items:
        order.items?.map((item) => ({
          productId: item.product_id,
          productName: item.product?.name || "Unknown Product",
          quantity: item.quantity,
          unitPrice: item.unit_price,
          totalPrice: item.total_price,
        })) || [],
      workflowState,
      timeline,
    };
  }
}
