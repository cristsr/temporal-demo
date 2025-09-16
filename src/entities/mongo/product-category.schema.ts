import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Document } from "mongoose";

export type ProductCategoryDocument = ProductCategory & Document;

@Schema({
  timestamps: true,
  collection: "productcategories",
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
})
export class ProductCategory {
  @Prop({ required: true, unique: true, index: true })
  name: string;

  @Prop({ required: true, unique: true, index: true })
  slug: string;

  @Prop({ index: "text" })
  description: string;

  @Prop({ index: true })
  parentCategory: string;

  @Prop([String])
  subcategories: string[];

  @Prop()
  image: string;

  @Prop([String])
  bannerImages: string[];

  @Prop({ default: 0, index: true })
  sortOrder: number;

  @Prop({ default: true, index: true })
  isActive: boolean;

  @Prop({ default: false })
  isFeatured: boolean;

  @Prop({
    type: {
      metaTitle: String,
      metaDescription: String,
      keywords: [String],
    },
  })
  seoData: {
    metaTitle?: string;
    metaDescription?: string;
    keywords?: string[];
  };

  @Prop({
    type: {
      showOnHomepage: { type: Boolean, default: false },
      showInNavigation: { type: Boolean, default: true },
      allowFiltering: { type: Boolean, default: true },
      enableSearch: { type: Boolean, default: true },
    },
  })
  displaySettings: {
    showOnHomepage: boolean;
    showInNavigation: boolean;
    allowFiltering: boolean;
    enableSearch: boolean;
  };

  @Prop({ type: Object })
  customData: Record<string, any>;

  @Prop({ default: Date.now })
  createdAt: Date;

  @Prop({ default: Date.now })
  updatedAt: Date;

  // Virtual fields
  get hasSubcategories(): boolean {
    return this.subcategories && this.subcategories.length > 0;
  }

  get isTopLevel(): boolean {
    return !this.parentCategory;
  }
}

export const ProductCategorySchema =
  SchemaFactory.createForClass(ProductCategory);

// Indexes
ProductCategorySchema.index({ name: "text", description: "text" });
ProductCategorySchema.index({ parentCategory: 1, isActive: 1 });
ProductCategorySchema.index({ sortOrder: 1, isActive: 1 });
ProductCategorySchema.index({ isFeatured: 1, isActive: 1 });

// Virtual fields
ProductCategorySchema.virtual("hasSubcategories").get(function () {
  return this.subcategories && this.subcategories.length > 0;
});

ProductCategorySchema.virtual("isTopLevel").get(function () {
  return !this.parentCategory;
});

// Middleware
ProductCategorySchema.pre("save", function (next) {
  this.updatedAt = new Date();

  // Auto-generate slug if not provided
  if (!this.slug) {
    this.slug = this.name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .trim();
  }

  next();
});
