import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Document } from "mongoose";

export type InventoryLogDocument = InventoryLog & Document;

@Schema({
  timestamps: true,
  collection: "inventorylogs",
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
})
export class InventoryLog {
  @Prop({ required: true, index: true })
  productId: string;

  @Prop({
    required: true,
    enum: [
      "reservation",
      "release",
      "sale",
      "restock",
      "adjustment",
      "return",
      "damage",
      "expired",
    ],
    index: true,
  })
  action:
    | "reservation"
    | "release"
    | "sale"
    | "restock"
    | "adjustment"
    | "return"
    | "damage"
    | "expired";

  @Prop({ required: true })
  quantity: number;

  @Prop()
  previousStock: number;

  @Prop()
  newStock: number;

  @Prop()
  previousReserved: number;

  @Prop()
  newReserved: number;

  @Prop({ index: true })
  orderId: string;

  @Prop({ index: true })
  userId: string;

  @Prop()
  reason: string;

  @Prop()
  reference: string;

  @Prop({
    type: {
      source: String, // 'manual', 'automatic', 'system', 'import'
      ipAddress: String,
      userAgent: String,
      correlationId: String,
    },
  })
  auditInfo: {
    source?: string;
    ipAddress?: string;
    userAgent?: string;
    correlationId?: string;
  };

  @Prop({ type: Object })
  metadata: Record<string, any>;

  @Prop({ default: Date.now, index: -1 })
  createdAt: Date;

  // Virtual fields
  get quantityChange(): number {
    return this.newStock - this.previousStock;
  }

  get isStockIncrease(): boolean {
    return this.quantityChange > 0;
  }

  get isStockDecrease(): boolean {
    return this.quantityChange < 0;
  }
}

export const InventoryLogSchema = SchemaFactory.createForClass(InventoryLog);

// Indexes
InventoryLogSchema.index({ productId: 1, createdAt: -1 });
InventoryLogSchema.index({ action: 1, createdAt: -1 });
InventoryLogSchema.index({ orderId: 1, createdAt: -1 });
InventoryLogSchema.index({ userId: 1, createdAt: -1 });
InventoryLogSchema.index({ createdAt: -1 });

// Virtual fields
InventoryLogSchema.virtual("quantityChange").get(function () {
  return this.newStock - this.previousStock;
});

InventoryLogSchema.virtual("isStockIncrease").get(function () {
  return this.quantityChange > 0;
});

InventoryLogSchema.virtual("isStockDecrease").get(function () {
  return this.quantityChange < 0;
});
