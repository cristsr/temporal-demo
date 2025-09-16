import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  Index,
} from "typeorm";
import { Order } from "./order.entity";

export interface Address {
  street: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
  isDefault?: boolean;
}

@Entity("customers")
@Index(["email"], { unique: true })
@Index(["status"])
export class Customer {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ length: 100, nullable: false })
  name: string;

  @Column({ unique: true, nullable: false })
  email: string;

  @Column({ length: 20, nullable: true })
  phone: string;

  @Column("jsonb", { nullable: true })
  address: Address;

  @Column({
    type: "enum",
    enum: ["active", "inactive", "suspended", "deleted"],
    default: "active",
  })
  status: "active" | "inactive" | "suspended" | "deleted";

  @Column("jsonb", { nullable: true })
  preferences: {
    notifications: boolean;
    marketing: boolean;
    language: string;
    currency: string;
  };

  @Column("jsonb", { nullable: true })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  // Relationships
  @OneToMany(() => Order, (order) => order.customer)
  orders: Order[];

  // Virtual fields
  get fullName(): string {
    return this.name;
  }

  get isActive(): boolean {
    return this.status === "active";
  }
}
