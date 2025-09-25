import {
  Controller,
  Post,
  Get,
  Put,
  Delete,
  Body,
  Param,
  Query,
  HttpStatus,
  ParseIntPipe,
  ValidationPipe,
  UseInterceptors,
  Logger,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiQuery,
  ApiBody,
} from '@nestjs/swagger';
import { IsNumber, IsString, IsOptional, IsArray, ValidateNested, Min } from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { OrdersService, CreateOrderRequest, CreateOrderResponse, OrderStatusResponse } from './orders.service';
import { OrderStatus } from '../../entities/order.entity';
import { MetricsService } from '../../common/observability/metrics.service';
import { TracingService } from '../../common/observability/tracing.service';

// DTOs
class OrderItemDto {
  @IsNumber()
  @Min(1)
  productId: number;

  @IsNumber()
  @Min(1)
  quantity: number;
}

class CreateOrderDto {
  @IsNumber()
  customerId: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @IsOptional()
  @IsString()
  shippingAddress?: string;

  @IsOptional()
  metadata?: Record<string, any>;
}

class UpdateShippingAddressDto {
  @IsString()
  shippingAddress: string;
}

class CancelOrderDto {
  @IsString()
  reason: string;
}

@ApiTags('Orders')
@Controller('orders')
export class OrdersController {
  private readonly logger = new Logger(OrdersController.name);

  constructor(
    private readonly ordersService: OrdersService,
    private readonly metricsService: MetricsService,
    private readonly tracingService: TracingService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create a new order' })
  @ApiBody({ type: CreateOrderDto })
  @ApiResponse({
    status: HttpStatus.CREATED,
    description: 'Order created successfully',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid order data',
  })
  async createOrder(
    @Body(ValidationPipe) createOrderDto: CreateOrderDto,
  ): Promise<CreateOrderResponse> {
    const startTime = Date.now();

    return this.tracingService.trace(
      'OrdersController.createOrder',
      async (span) => {
        try {
          span.setTag('http.method', 'POST');
          span.setTag('customer.id', createOrderDto.customerId);
          span.setTag('items.count', createOrderDto.items.length);

          const result = await this.ordersService.createOrder(createOrderDto);

          // Record metrics
          this.metricsService.recordHttpRequest(
            'POST',
            '/orders',
            HttpStatus.CREATED,
            Date.now() - startTime,
          );

          this.logger.log(`Order ${result.orderId} created for customer ${createOrderDto.customerId}`);
          return result;
        } catch (error) {
          this.metricsService.recordHttpRequest(
            'POST',
            '/orders',
            HttpStatus.BAD_REQUEST,
            Date.now() - startTime,
          );
          throw error;
        }
      },
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get order status and details' })
  @ApiParam({ name: 'id', description: 'Order ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Order details retrieved successfully',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Order not found',
  })
  async getOrder(
    @Param('id', ParseIntPipe) orderId: number,
  ): Promise<OrderStatusResponse> {
    const startTime = Date.now();

    return this.tracingService.trace(
      'OrdersController.getOrder',
      async (span) => {
        try {
          span.setTag('http.method', 'GET');
          span.setTag('order.id', orderId);

          const result = await this.ordersService.getOrderStatus(orderId);

          this.metricsService.recordHttpRequest(
            'GET',
            '/orders/:id',
            HttpStatus.OK,
            Date.now() - startTime,
          );

          return result;
        } catch (error) {
          const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
          this.metricsService.recordHttpRequest(
            'GET',
            '/orders/:id',
            statusCode,
            Date.now() - startTime,
          );
          throw error;
        }
      },
    );
  }

  @Get()
  @ApiOperation({ summary: 'List orders with filtering and pagination' })
  @ApiQuery({ name: 'customerId', required: false, description: 'Filter by customer ID' })
  @ApiQuery({ name: 'status', required: false, enum: OrderStatus, description: 'Filter by order status' })
  @ApiQuery({ name: 'limit', required: false, description: 'Number of orders to return (default: 20)' })
  @ApiQuery({ name: 'offset', required: false, description: 'Number of orders to skip (default: 0)' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Orders retrieved successfully',
  })
  async listOrders(
    @Query('customerId') customerId?: number,
    @Query('status') status?: OrderStatus,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ): Promise<{
    orders: OrderStatusResponse[];
    total: number;
    hasMore: boolean;
  }> {
    const startTime = Date.now();

    return this.tracingService.trace(
      'OrdersController.listOrders',
      async (span) => {
        try {
          span.setTag('http.method', 'GET');
          span.setTag('query.customerId', customerId);
          span.setTag('query.status', status);
          span.setTag('query.limit', limit || 20);
          span.setTag('query.offset', offset || 0);

          const result = await this.ordersService.listOrders({
            customerId: customerId ? Number(customerId) : undefined,
            status,
            limit: limit ? Number(limit) : undefined,
            offset: offset ? Number(offset) : undefined,
          });

          this.metricsService.recordHttpRequest(
            'GET',
            '/orders',
            HttpStatus.OK,
            Date.now() - startTime,
          );

          return result;
        } catch (error) {
          this.metricsService.recordHttpRequest(
            'GET',
            '/orders',
            HttpStatus.INTERNAL_SERVER_ERROR,
            Date.now() - startTime,
          );
          throw error;
        }
      },
    );
  }

  @Put(':id/shipping-address')
  @ApiOperation({ summary: 'Update order shipping address' })
  @ApiParam({ name: 'id', description: 'Order ID' })
  @ApiBody({ type: UpdateShippingAddressDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Shipping address updated successfully',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Order not found',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Cannot update shipping address for this order',
  })
  async updateShippingAddress(
    @Param('id', ParseIntPipe) orderId: number,
    @Body(ValidationPipe) updateDto: UpdateShippingAddressDto,
  ): Promise<{ message: string }> {
    const startTime = Date.now();

    return this.tracingService.trace(
      'OrdersController.updateShippingAddress',
      async (span) => {
        try {
          span.setTag('http.method', 'PUT');
          span.setTag('order.id', orderId);

          await this.ordersService.updateShippingAddress(orderId, updateDto.shippingAddress);

          this.metricsService.recordHttpRequest(
            'PUT',
            '/orders/:id/shipping-address',
            HttpStatus.OK,
            Date.now() - startTime,
          );

          this.logger.log(`Shipping address updated for order ${orderId}`);
          return { message: 'Shipping address updated successfully' };
        } catch (error) {
          const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
          this.metricsService.recordHttpRequest(
            'PUT',
            '/orders/:id/shipping-address',
            statusCode,
            Date.now() - startTime,
          );
          throw error;
        }
      },
    );
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Cancel an order' })
  @ApiParam({ name: 'id', description: 'Order ID' })
  @ApiBody({ type: CancelOrderDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Order cancelled successfully',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Order not found',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Cannot cancel this order',
  })
  async cancelOrder(
    @Param('id', ParseIntPipe) orderId: number,
    @Body(ValidationPipe) cancelDto: CancelOrderDto,
  ): Promise<{ message: string }> {
    const startTime = Date.now();

    return this.tracingService.trace(
      'OrdersController.cancelOrder',
      async (span) => {
        try {
          span.setTag('http.method', 'DELETE');
          span.setTag('order.id', orderId);
          span.setTag('cancellation.reason', cancelDto.reason);

          await this.ordersService.cancelOrder(orderId, cancelDto.reason);

          this.metricsService.recordHttpRequest(
            'DELETE',
            '/orders/:id',
            HttpStatus.OK,
            Date.now() - startTime,
          );

          this.logger.log(`Order ${orderId} cancelled: ${cancelDto.reason}`);
          return { message: 'Order cancelled successfully' };
        } catch (error) {
          const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
          this.metricsService.recordHttpRequest(
            'DELETE',
            '/orders/:id',
            statusCode,
            Date.now() - startTime,
          );
          throw error;
        }
      },
    );
  }

  @Get(':id/history')
  @ApiOperation({ summary: 'Get order workflow execution history' })
  @ApiParam({ name: 'id', description: 'Order ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Order history retrieved successfully',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Order not found',
  })
  async getOrderHistory(
    @Param('id', ParseIntPipe) orderId: number,
  ): Promise<{ orderId: number; history: any[] }> {
    const startTime = Date.now();

    return this.tracingService.trace(
      'OrdersController.getOrderHistory',
      async (span) => {
        try {
          span.setTag('http.method', 'GET');
          span.setTag('order.id', orderId);

          const history = await this.ordersService.getOrderHistory(orderId);

          this.metricsService.recordHttpRequest(
            'GET',
            '/orders/:id/history',
            HttpStatus.OK,
            Date.now() - startTime,
          );

          return { orderId, history };
        } catch (error) {
          const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
          this.metricsService.recordHttpRequest(
            'GET',
            '/orders/:id/history',
            statusCode,
            Date.now() - startTime,
          );
          throw error;
        }
      },
    );
  }

  @Get(':id/workflow-state')
  @ApiOperation({ summary: 'Get current workflow state for debugging' })
  @ApiParam({ name: 'id', description: 'Order ID' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Workflow state retrieved successfully',
  })
  async getWorkflowState(
    @Param('id', ParseIntPipe) orderId: number,
  ): Promise<{ orderId: number; workflowState: any }> {
    const startTime = Date.now();

    return this.tracingService.trace(
      'OrdersController.getWorkflowState',
      async (span) => {
        try {
          span.setTag('http.method', 'GET');
          span.setTag('order.id', orderId);

          const order = await this.ordersService.getOrderStatus(orderId);

          let workflowState = null;
          if (order.workflowId) {
            try {
              workflowState = await this.ordersService['workflowService'].getOrderState(order.workflowId);
            } catch (error) {
              this.logger.warn(`Failed to get workflow state for order ${orderId}: ${error.message}`);
            }
          }

          this.metricsService.recordHttpRequest(
            'GET',
            '/orders/:id/workflow-state',
            HttpStatus.OK,
            Date.now() - startTime,
          );

          return { orderId, workflowState };
        } catch (error) {
          const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
          this.metricsService.recordHttpRequest(
            'GET',
            '/orders/:id/workflow-state',
            statusCode,
            Date.now() - startTime,
          );
          throw error;
        }
      },
    );
  }
}