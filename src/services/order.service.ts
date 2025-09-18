import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, DataSource } from "typeorm";
import {
  Customer,
  Order,
  OrderItem,
  InventoryReservation,
} from "../entities/postgres";

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);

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
  ) {}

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
  }): Promise<Order> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Verificar que el cliente existe
      const customer = await queryRunner.manager.findOne(Customer, {
        where: { id: createOrderDto.customerId },
      });

      if (!customer) {
        throw new Error("Customer not found");
      }

      // Crear la orden
      const order = queryRunner.manager.create(Order, {
        customerId: createOrderDto.customerId,
        shippingAddress: createOrderDto.shippingAddress,
        paymentMethod: createOrderDto.paymentMethod as any,
        status: "pending",
        paymentStatus: "pending",
        totalAmount: 0,
        subtotalAmount: 0,
        taxAmount: 0,
        shippingAmount: 10.0, // Fijo por simplicidad
        notes: {
          customer: createOrderDto.notes,
          internal: `Order created via API at ${new Date().toISOString()}`,
        },
      });

      const savedOrder = await queryRunner.manager.save(Order, order);

      // Crear los items de la orden
      let subtotalAmount = 0;
      const orderItems: OrderItem[] = [];

      for (const itemDto of createOrderDto.items) {
        const totalPrice = itemDto.unitPrice * itemDto.quantity;
        subtotalAmount += totalPrice;

        const orderItem = queryRunner.manager.create(OrderItem, {
          orderId: savedOrder.id,
          productId: itemDto.productId,
          productName: `Product ${itemDto.productId}`, // Se obtendría del ProductService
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

      // Calcular impuestos y totales
      const taxAmount = subtotalAmount * 0.1; // 10% de impuestos
      savedOrder.subtotalAmount = subtotalAmount;
      savedOrder.taxAmount = taxAmount;
      savedOrder.totalAmount =
        subtotalAmount + taxAmount + savedOrder.shippingAmount;

      await queryRunner.manager.save(Order, savedOrder);

      await queryRunner.commitTransaction();

      // Cargar la orden completa con relaciones
      return await this.orderRepository.findOne({
        where: { id: savedOrder.id },
        relations: ["customer", "items"],
      });
    } catch (error) {
      await queryRunner.rollbackTransaction();
      this.logger.error("Error creating order:", error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async findOrderById(id: string): Promise<Order | null> {
    return await this.orderRepository.findOne({
      where: { id },
      relations: ["customer", "items"],
    });
  }

  async updateOrderStatus(
    id: string,
    status: Order["status"],
    reason?: string,
    metadata?: any,
  ): Promise<Order> {
    const order = await this.findOrderById(id);
    if (!order) {
      throw new Error("Order not found");
    }

    // Validar transiciones de estado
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

    return await this.findOrderById(id);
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
      delivered: [], // Terminal state
      cancelled: [], // Terminal state
      failed: ["pending"], // Can retry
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

    return { orders, total };
  }

  async cancelOrder(
    id: string,
    reason: string,
    refundRequested = false,
  ): Promise<any> {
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

    try {
      // Actualizar estado de la orden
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

      // Liberar reservas de inventario si existen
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

      return {
        orderId: id,
        status: "cancelled",
        reason,
        refundRequested,
        reservationsReleased: reservations.length,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async getOrderTimeline(id: string): Promise<any[]> {
    const order = await this.findOrderById(id);
    if (!order) {
      throw new Error("Order not found");
    }

    const timeline = [
      {
        event: "order_created",
        timestamp: order.createdAt,
        status: "pending",
        description: "Order was created",
      },
    ];

    // Agregar eventos del historial de estado si existe
    if (order.metadata?.statusHistory) {
      order.metadata.statusHistory.forEach((entry: any) => {
        timeline.push({
          event: "status_change",
          timestamp: new Date(entry.timestamp),
          status: entry.to,
          description: `Status changed from ${entry.from} to ${entry.to}`,
          reason: entry.reason,
        } as any);
      });
    }

    return timeline.sort(
      (a, b) => a.timestamp.getTime() - b.timestamp.getTime(),
    );
  }

  // Simular latencia para chaos testing
  async simulateOrderProcessingDelay(): Promise<void> {
    const delay = Math.floor(Math.random() * 3000) + 500; // 500ms - 3.5s
    await new Promise((resolve) => setTimeout(resolve, delay));

    // 5% de probabilidad de fallo simulado
    if (Math.random() < 0.05) {
      throw new Error("Order processing service temporarily unavailable");
    }
  }

  // Métodos adicionales para estadísticas
  async getOrderStatistics(customerId?: string): Promise<any> {
    const queryBuilder = this.orderRepository.createQueryBuilder("order");

    if (customerId) {
      queryBuilder.where("order.customerId = :customerId", { customerId });
    }

    const [orders, totalCount] = await queryBuilder.getManyAndCount();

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
}
