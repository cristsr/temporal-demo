import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
  CreateDateColumn,
  UpdateDateColumn,
} from "typeorm";
import { Order } from "./order.entity";

@Entity("order_items")
@Index(["orderId"])
@Index(["productId"])
export class OrderItem {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column("uuid")
  orderId: string;

  @Column({ length: 50, nullable: false })
  productId: string;

  @Column({ length: 255, nullable: false })
  productName: string;

  @Column({ length: 50, nullable: true })
  productSku: string;

  @Column("int", { nullable: false })
  quantity: number;

  @Column("decimal", { precision: 12, scale: 2, nullable: false })
  unitPrice: number;

  @Column("decimal", { precision: 12, scale: 2, nullable: false })
  totalPrice: number;

  @Column("decimal", { precision: 12, scale: 2, default: 0 })
  discountAmount: number;

  @Column("decimal", { precision: 12, scale: 2, default: 0 })
  taxAmount: number;

  @Column("jsonb", { nullable: true })
  productSnapshot: {
    name: string;
    description: string;
    category: string;
    brand: string;
    images: string[];
    attributes: Record<string, any>;
  };

  @Column("jsonb", { nullable: true })
  customizations: Record<string, any>;

  @Column("jsonb", { nullable: true })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  // Relationships
  @ManyToOne(() => Order, (order) => order.items, { onDelete: "CASCADE" })
  @JoinColumn({ name: "orderId" })
  order: Order;

  // Virtual fields
  get finalPrice(): number {
    return this.totalPrice - this.discountAmount + this.taxAmount;
  }

  get hasDiscount(): boolean {
    return this.discountAmount > 0;
  }
}
