import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Document, Schema as MongooseSchema } from "mongoose";

export type ProductDocument = Product & Document;

@Schema({
  timestamps: true,
  collection: "products",
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
})
export class Product {
  @Prop({ required: true, unique: true, index: true })
  sku: string;

  @Prop({ required: true, index: "text" })
  name: string;

  @Prop({ required: true, index: "text" })
  description: string;

  @Prop({ required: true, index: true })
  category: string;

  @Prop({ required: true })
  subcategory: string;

  @Prop({ required: true, min: 0, index: true })
  price: number;

  @Prop({ min: 0, default: 0 })
  discountPrice: number;

  @Prop({ required: true, min: 0, index: true })
  stockQuantity: number;

  @Prop({ min: 0, default: 0 })
  reservedQuantity: number;

  @Prop({ min: 0, default: 5 })
  minStockLevel: number;

  @Prop({ min: 0, default: 0 })
  maxStockLevel: number;

  @Prop([String])
  images: string[];

  @Prop({
    type: {
      weight: { type: Number, required: true },
      dimensions: {
        length: { type: Number, required: true },
        width: { type: Number, required: true },
        height: { type: Number, required: true },
      },
      unit: { type: String, default: "kg" },
    },
  })
  physicalAttributes: {
    weight: number;
    dimensions: {
      length: number;
      width: number;
      height: number;
    };
    unit: string;
  };

  @Prop([
    {
      name: { type: String, required: true },
      value: { type: String, required: true },
      type: {
        type: String,
        enum: ["text", "number", "boolean", "color", "size"],
        default: "text",
      },
    },
  ])
  attributes: Array<{
    name: string;
    value: string;
    type: "text" | "number" | "boolean" | "color" | "size";
  }>;

  @Prop({
    type: String,
    enum: ["active", "inactive", "discontinued", "out_of_stock"],
    default: "active",
    index: true,
  })
  status: "active" | "inactive" | "discontinued" | "out_of_stock";

  @Prop({ index: true })
  supplier: string;

  @Prop({ index: true })
  brand: string;

  @Prop({ type: [String], index: "text" })
  tags: string[];

  @Prop({
    type: {
      enabled: { type: Boolean, default: true },
      score: { type: Number, default: 0, min: 0, max: 5 },
      reviews: { type: Number, default: 0, min: 0 },
    },
    index: { "rating.score": -1 },
  })
  rating: {
    enabled: boolean;
    score: number;
    reviews: number;
  };

  @Prop({
    type: {
      metaTitle: String,
      metaDescription: String,
      keywords: [String],
      slug: String,
    },
  })
  seoData: {
    metaTitle?: string;
    metaDescription?: string;
    keywords?: string[];
    slug?: string;
  };

  @Prop({
    type: {
      featured: { type: Boolean, default: false },
      trending: { type: Boolean, default: false },
      newArrival: { type: Boolean, default: false },
      bestSeller: { type: Boolean, default: false },
    },
  })
  flags: {
    featured: boolean;
    trending: boolean;
    newArrival: boolean;
    bestSeller: boolean;
  };

  @Prop({ type: MongooseSchema.Types.Mixed })
  customData: Record<string, any>;

  @Prop({ default: Date.now })
  createdAt: Date;

  @Prop({ default: Date.now })
  updatedAt: Date;

  // Virtual fields
  get availableQuantity(): number {
    return Math.max(0, this.stockQuantity - this.reservedQuantity);
  }

  get isInStock(): boolean {
    return this.availableQuantity > 0 && this.status === "active";
  }

  get isLowStock(): boolean {
    return this.availableQuantity <= this.minStockLevel;
  }

  get hasDiscount(): boolean {
    return this.discountPrice > 0 && this.discountPrice < this.price;
  }

  get finalPrice(): number {
    return this.hasDiscount ? this.discountPrice : this.price;
  }

  get discountPercentage(): number {
    if (!this.hasDiscount) return 0;
    return Math.round(((this.price - this.discountPrice) / this.price) * 100);
  }
}

export const ProductSchema = SchemaFactory.createForClass(Product);

// Indexes
ProductSchema.index({ name: "text", description: "text", tags: "text" });
ProductSchema.index({ category: 1, status: 1 });
ProductSchema.index({ price: 1, category: 1 });
ProductSchema.index({ "rating.score": -1, "rating.reviews": -1 });
ProductSchema.index({ stockQuantity: 1, status: 1 });
ProductSchema.index({ brand: 1, category: 1 });
ProductSchema.index({ "flags.featured": 1, "flags.trending": 1 });
ProductSchema.index({ createdAt: -1 });
ProductSchema.index({ updatedAt: -1 });

// Virtual fields
ProductSchema.virtual("availableQuantity").get(function () {
  return Math.max(0, this.stockQuantity - this.reservedQuantity);
});

ProductSchema.virtual("isInStock").get(function () {
  return this.availableQuantity > 0 && this.status === "active";
});

ProductSchema.virtual("isLowStock").get(function () {
  return this.availableQuantity <= this.minStockLevel;
});

ProductSchema.virtual("hasDiscount").get(function () {
  return this.discountPrice > 0 && this.discountPrice < this.price;
});

ProductSchema.virtual("finalPrice").get(function () {
  return this.hasDiscount ? this.discountPrice : this.price;
});

ProductSchema.virtual("discountPercentage").get(function () {
  if (!this.hasDiscount) return 0;
  return Math.round(((this.price - this.discountPrice) / this.price) * 100);
});

// Middleware
ProductSchema.pre("save", function (next) {
  this.updatedAt = new Date();

  // Auto-generate SEO slug if not provided
  if (!this.seoData?.slug) {
    const slug = this.name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .trim();

    if (!this.seoData) this.seoData = {};
    this.seoData.slug = slug;
  }

  // Auto-update status based on stock
  if (this.stockQuantity <= 0 && this.status === "active") {
    this.status = "out_of_stock";
  } else if (this.stockQuantity > 0 && this.status === "out_of_stock") {
    this.status = "active";
  }

  next();
});
