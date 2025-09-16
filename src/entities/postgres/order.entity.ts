import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
  BeforeInsert,
} from "typeorm";
import { Customer } from "./customer.entity";
import { OrderItem } from "./order-item.entity";

export interface ShippingAddress {
  street: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
  recipientName?: string;
  recipientPhone?: string;
  instructions?: string;
}

@Entity("orders")
@Index(["customerId"])
@Index(["status"])
@Index(["paymentStatus"])
@Index(["createdAt"])
@Index(["orderNumber"], { unique: true })
export class Order {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ length: 50, unique: true, nullable: false })
  orderNumber: string;

  @Column("uuid")
  customerId: string;

  @Column("decimal", { precision: 12, scale: 2, nullable: false })
  totalAmount: number;

  @Column("decimal", { precision: 12, scale: 2, default: 0 })
  subtotalAmount: number;

  @Column("decimal", { precision: 12, scale: 2, default: 0 })
  taxAmount: number;

  @Column("decimal", { precision: 12, scale: 2, default: 0 })
  shippingAmount: number;

  @Column("decimal", { precision: 12, scale: 2, default: 0 })
  discountAmount: number;

  @Column({
    type: "enum",
    enum: [
      "pending",
      "processing",
      "confirmed",
      "shipped",
      "delivered",
      "cancelled",
      "failed",
    ],
    default: "pending",
  })
  status:
    | "pending"
    | "processing"
    | "confirmed"
    | "shipped"
    | "delivered"
    | "cancelled"
    | "failed";

  @Column({
    type: "enum",
    enum: ["credit_card", "debit_card", "paypal", "bank_transfer", "cash"],
    default: "credit_card",
  })
  paymentMethod:
    | "credit_card"
    | "debit_card"
    | "paypal"
    | "bank_transfer"
    | "cash";

  @Column({
    type: "enum",
    enum: [
      "pending",
      "processing",
      "completed",
      "failed",
      "refunded",
      "partially_refunded",
    ],
    default: "pending",
  })
  paymentStatus:
    | "pending"
    | "processing"
    | "completed"
    | "failed"
    | "refunded"
    | "partially_refunded";

  @Column({ length: 100, nullable: true })
  transactionId: string;

  @Column("jsonb", { nullable: true })
  shippingAddress: ShippingAddress;

  @Column({ length: 100, nullable: true })
  trackingNumber: string;

  @Column({ nullable: true })
  estimatedDelivery: Date;

  @Column({ nullable: true })
  actualDelivery: Date;

  @Column("jsonb", { nullable: true })
  notes: {
    customer?: string;
    internal?: string;
    delivery?: string;
  };

  @Column("jsonb", { nullable: true })
  metadata?: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  // Relationships
  @ManyToOne(() => Customer, (customer) => customer.orders)
  @JoinColumn({ name: "customerId" })
  customer: Customer;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: true })
  items: OrderItem[];

  @BeforeInsert()
  generateOrderNumber() {
    if (!this.orderNumber) {
      const timestamp = Date.now().toString();
      const random = Math.random().toString(36).substring(2, 8).toUpperCase();
      this.orderNumber = `ORD-${timestamp.slice(-8)}-${random}`;
    }
  }

  // Virtual fields
  get isCompleted(): boolean {
    return this.status === "delivered";
  }

  get isPending(): boolean {
    return this.status === "pending";
  }

  get canBeCancelled(): boolean {
    return ["pending", "processing"].includes(this.status);
  }

  get totalItems(): number {
    return this.items?.reduce((sum, item) => sum + item.quantity, 0) || 0;
  }
}
