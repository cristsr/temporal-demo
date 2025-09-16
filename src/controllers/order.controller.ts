import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  UseInterceptors,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiResponse } from "@nestjs/swagger";

import { OrderService } from "../services/order.service";
import { CacheInterceptor } from "../interceptors/cache.interceptor";
import { MetricsInterceptor } from "../interceptors/metrics.interceptor";
import { Cache, CacheProfiles } from "../decorators/cache.decorator";

@ApiTags("orders")
@Controller("orders")
@UseInterceptors(CacheInterceptor, MetricsInterceptor)
export class OrderController {
  private readonly logger = new Logger(OrderController.name);

  constructor(private readonly orderService: OrderService) {}

  @Post()
  @ApiOperation({ summary: "Create a new order" })
  async createOrder(
    @Body()
    createOrderDto: {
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
    },
  ) {
    try {
      // Simulate order processing delay for chaos testing
      await this.orderService.simulateOrderProcessingDelay();

      // Validate order data
      if (!createOrderDto.items || createOrderDto.items.length === 0) {
        throw new HttpException(
          {
            success: false,
            error: "Order must contain at least one item",
            code: "EMPTY_ORDER",
          },
          HttpStatus.BAD_REQUEST,
        );
      }

      // Check for invalid quantities
      const invalidItems = createOrderDto.items.filter(
        (item) => item.quantity <= 0,
      );
      if (invalidItems.length > 0) {
        throw new HttpException(
          {
            success: false,
            error: "All items must have positive quantities",
            code: "INVALID_QUANTITIES",
          },
          HttpStatus.BAD_REQUEST,
        );
      }

      const order = await this.orderService.createOrder(createOrderDto);

      this.logger.log(`✅ Order created successfully: ${order.id}`);

      return {
        success: true,
        data: order,
        message: "Order created successfully",
      };
    } catch (error) {
      this.logger.error("Error creating order:", error);

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        {
          success: false,
          error: error.message || "Failed to create order",
          code: "ORDER_CREATION_FAILED",
        },
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  @Get(":id")
  @ApiOperation({ summary: "Get order by ID" })
  @Cache(CacheProfiles.OrderData(["order"]))
  async getOrder(@Param("id") id: string) {
    try {
      const order = await this.orderService.findOrderById(id);

      if (!order) {
        throw new HttpException(
          {
            success: false,
            error: "Order not found",
            code: "ORDER_NOT_FOUND",
          },
          HttpStatus.NOT_FOUND,
        );
      }

      return {
        success: true,
        data: order,
        meta: {
          itemCount: order.items?.length || 0,
          canBeCancelled: order.canBeCancelled,
        },
      };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      this.logger.error(`Error fetching order ${id}:`, error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to fetch order",
          code: "ORDER_FETCH_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("customer/:customerId")
  @ApiOperation({ summary: "Get orders for a customer" })
  @Cache(CacheProfiles.OrderData(["order", "customer"]))
  async getCustomerOrders(
    @Param("customerId") customerId: string,
    @Query("status") status?: string,
    @Query("page") page: string = "1",
    @Query("limit") limit: string = "20",
  ) {
    try {
      const pageNum = Math.max(1, parseInt(page));
      const limitNum = Math.min(100, Math.max(1, parseInt(limit)));

      const result = await this.orderService.findOrdersByCustomer(
        customerId,
        limitNum,
        pageNum,
        status,
      );

      return {
        success: true,
        data: result.orders,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: result.total,
          totalPages: Math.ceil(result.total / limitNum),
        },
        meta: {
          customerId,
          statusFilter: status || "all",
        },
      };
    } catch (error) {
      this.logger.error(
        `Error fetching orders for customer ${customerId}:`,
        error,
      );
      throw new HttpException(
        {
          success: false,
          error: "Failed to fetch customer orders",
          code: "CUSTOMER_ORDERS_FETCH_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Put(":id/status")
  @ApiOperation({ summary: "Update order status" })
  async updateOrderStatus(
    @Param("id") id: string,
    @Body() updateDto: { status: string; reason?: string; metadata?: any },
  ) {
    try {
      const validStatuses = [
        "pending",
        "processing",
        "confirmed",
        "shipped",
        "delivered",
        "cancelled",
        "failed",
      ];

      if (!validStatuses.includes(updateDto.status)) {
        throw new HttpException(
          {
            success: false,
            error: `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
            code: "INVALID_STATUS",
          },
          HttpStatus.BAD_REQUEST,
        );
      }

      const order = await this.orderService.updateOrderStatus(
        id,
        updateDto.status as any,
        updateDto.reason,
        updateDto.metadata,
      );

      // Invalidate related cache
      // This would be handled by the cache interceptor with proper tagging

      return {
        success: true,
        data: order,
        message: `Order status updated to ${updateDto.status}`,
      };
    } catch (error) {
      this.logger.error(`Error updating order status ${id}:`, error);

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        {
          success: false,
          error: "Failed to update order status",
          code: "ORDER_STATUS_UPDATE_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post(":id/cancel")
  @ApiOperation({ summary: "Cancel an order" })
  async cancelOrder(
    @Param("id") id: string,
    @Body() cancelDto: { reason: string; refundRequested?: boolean },
  ) {
    try {
      const result = await this.orderService.cancelOrder(
        id,
        cancelDto.reason,
        cancelDto.refundRequested,
      );

      return {
        success: true,
        data: result,
        message: "Order cancelled successfully",
      };
    } catch (error) {
      this.logger.error(`Error cancelling order ${id}:`, error);

      if (error.message.includes("cannot be cancelled")) {
        throw new HttpException(
          {
            success: false,
            error: "Order cannot be cancelled in its current status",
            code: "ORDER_NOT_CANCELLABLE",
          },
          HttpStatus.CONFLICT,
        );
      }

      throw new HttpException(
        {
          success: false,
          error: "Failed to cancel order",
          code: "ORDER_CANCELLATION_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get(":id/timeline")
  @ApiOperation({ summary: "Get order status timeline" })
  @Cache(CacheProfiles.Fast(["order", "timeline"]))
  async getOrderTimeline(@Param("id") id: string) {
    try {
      const timeline = await this.orderService.getOrderTimeline(id);

      return {
        success: true,
        data: timeline,
      };
    } catch (error) {
      this.logger.error(`Error fetching order timeline ${id}:`, error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to fetch order timeline",
          code: "ORDER_TIMELINE_FETCH_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("statistics/summary")
  @ApiOperation({ summary: "Get order statistics summary" })
  @Cache(CacheProfiles.Aggregation(["order", "stats"]))
  async getOrderStatistics(@Query("customerId") customerId?: string) {
    try {
      const statistics = await this.orderService.getOrderStatistics(customerId);

      return {
        success: true,
        data: statistics,
        meta: {
          customerId: customerId || "all",
          generatedAt: new Date().toISOString(),
        },
      };
    } catch (error) {
      this.logger.error("Error fetching order statistics:", error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to fetch order statistics",
          code: "ORDER_STATISTICS_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
