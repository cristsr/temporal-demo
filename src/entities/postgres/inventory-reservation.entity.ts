import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  BeforeInsert,
} from "typeorm";

@Entity("inventory_reservations")
@Index(["productId"])
@Index(["orderId"])
@Index(["status"])
@Index(["expiresAt"])
export class InventoryReservation {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ length: 50, nullable: false })
  orderId: string;

  @Column({ length: 50, nullable: false })
  productId: string;

  @Column("int", { nullable: false })
  quantity: number;

  @Column({
    type: "enum",
    enum: ["reserved", "confirmed", "released", "expired"],
    default: "reserved",
  })
  status: "reserved" | "confirmed" | "released" | "expired";

  @Column("timestamp", { nullable: false })
  expiresAt: Date;

  @Column({ length: 255, nullable: true })
  reason: string;

  @Column({ length: 100, nullable: true })
  reservedBy: string;

  @Column("jsonb", { nullable: true })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @BeforeInsert()
  setExpirationTime() {
    if (!this.expiresAt) {
      // Default expiration: 30 minutes from now
      this.expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    }
  }

  // Virtual fields
  get isExpired(): boolean {
    return new Date() > this.expiresAt;
  }

  get isActive(): boolean {
    return this.status === "reserved" && !this.isExpired;
  }

  get timeUntilExpiration(): number {
    return Math.max(0, this.expiresAt.getTime() - Date.now());
  }

  get minutesUntilExpiration(): number {
    return Math.floor(this.timeUntilExpiration / (1000 * 60));
  }
}
