import { Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import {
  Product,
  ProductDocument,
  InventoryLog,
  InventoryLogDocument,
} from "../entities/mongo";

@Injectable()
export class ProductService {
  private readonly logger = new Logger(ProductService.name);

  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(InventoryLog.name)
    private readonly inventoryLogModel: Model<InventoryLogDocument>,
  ) {}

  async findProducts(filter: {
    category?: string;
    search?: string;
    priceMin?: number;
    priceMax?: number;
    inStock?: boolean;
    limit?: number;
    skip?: number;
  }): Promise<{ products: Product[]; total: number }> {
    const query: any = {};

    // Filtros de categoría
    if (filter.category) {
      query.category = filter.category;
    }

    // Búsqueda de texto
    if (filter.search) {
      query.$or = [
        { name: { $regex: filter.search, $options: "i" } },
        { description: { $regex: filter.search, $options: "i" } },
        { tags: { $in: [new RegExp(filter.search, "i")] } },
        { brand: { $regex: filter.search, $options: "i" } },
      ];
    }

    // Filtros de precio
    if (filter.priceMin !== undefined || filter.priceMax !== undefined) {
      query.price = {};
      if (filter.priceMin !== undefined) query.price.$gte = filter.priceMin;
      if (filter.priceMax !== undefined) query.price.$lte = filter.priceMax;
    }

    // Filtro de stock
    if (filter.inStock) {
      query.stockQuantity = { $gt: 0 };
      query.status = "active";
    }

    // Solo productos activos por defecto
    if (!query.status) {
      query.status = { $in: ["active"] };
    }

    const [products, total] = await Promise.all([
      this.productModel
        .find(query)
        .skip(filter.skip || 0)
        .limit(filter.limit || 20)
        .sort({ createdAt: -1 })
        .lean()
        .exec(),
      this.productModel.countDocuments(query).exec(),
    ]);

    return { products: products as Product[], total };
  }

  async findProductById(id: string): Promise<Product | null> {
    try {
      return (await this.productModel.findById(id).lean().exec()) as Product;
    } catch (error) {
      this.logger.error(`Error finding product by ID ${id}:`, error);
      return null;
    }
  }

  async getPopularProducts(limit = 10): Promise<Product[]> {
    return (await this.productModel
      .find({
        status: "active",
        stockQuantity: { $gt: 0 },
      })
      .sort({
        "rating.score": -1,
        "rating.reviews": -1,
        "flags.trending": -1,
      })
      .limit(limit)
      .lean()
      .exec()) as Product[];
  }

  async getFeaturedProducts(category?: string, limit = 12): Promise<Product[]> {
    const query: any = {
      status: "active",
      "flags.featured": true,
      stockQuantity: { $gt: 0 },
    };

    if (category) {
      query.category = category;
    }

    return (await this.productModel
      .find(query)
      .sort({ "rating.score": -1, createdAt: -1 })
      .limit(limit)
      .lean()
      .exec()) as Product[];
  }

  async getLowStockProducts(threshold = 10): Promise<Product[]> {
    return (await this.productModel
      .find({
        status: "active",
        $expr: {
          $lte: [
            { $subtract: ["$stockQuantity", "$reservedQuantity"] },
            "$minStockLevel",
          ],
        },
        stockQuantity: { $lte: threshold },
      })
      .sort({ stockQuantity: 1 })
      .lean()
      .exec()) as Product[];
  }

  async getSearchSuggestions(query: string, limit = 10): Promise<string[]> {
    const suggestions = new Set<string>();

    // Buscar en nombres de productos
    const products = await this.productModel
      .find({
        name: { $regex: query, $options: "i" },
        status: "active",
      })
      .select("name brand")
      .limit(limit * 2)
      .lean()
      .exec();

    products.forEach((product) => {
      suggestions.add(product.name);
      if (product.brand) {
        suggestions.add(product.brand);
      }
    });

    return Array.from(suggestions).slice(0, limit);
  }

  async getRelatedProducts(
    category: string,
    excludeId: string,
    limit = 4,
  ): Promise<Product[]> {
    return (await this.productModel
      .find({
        category,
        _id: { $ne: excludeId },
        status: "active",
        stockQuantity: { $gt: 0 },
      })
      .sort({ "rating.score": -1 })
      .limit(limit)
      .lean()
      .exec()) as Product[];
  }

  async reserveStock(
    productId: string,
    quantity: number,
    orderId: string,
    expiresIn = 1800, // 30 minutos por defecto
  ): Promise<any> {
    const session = await this.productModel.db.startSession();
    session.startTransaction();

    try {
      const product = await this.productModel
        .findById(productId)
        .session(session);

      if (!product) {
        throw new Error("Product not found");
      }

      const availableStock = product.stockQuantity - product.reservedQuantity;

      if (availableStock < quantity) {
        throw new Error(
          `Insufficient stock. Available: ${availableStock}, Requested: ${quantity}`,
        );
      }

      // Actualizar stock reservado
      await this.productModel.updateOne(
        { _id: productId },
        { $inc: { reservedQuantity: quantity } },
        { session },
      );

      // Crear log de inventario
      await this.inventoryLogModel.create(
        [
          {
            productId,
            action: "reservation",
            quantity,
            previousStock: availableStock,
            newStock: availableStock - quantity,
            previousReserved: product.reservedQuantity,
            newReserved: product.reservedQuantity + quantity,
            orderId,
            reason: "Stock reservation for order",
            auditInfo: {
              source: "system",
              correlationId: `reserve-${orderId}-${Date.now()}`,
            },
          },
        ],
        { session },
      );

      await session.commitTransaction();

      return {
        productId,
        quantityReserved: quantity,
        availableStock: availableStock - quantity,
        reservedUntil: new Date(Date.now() + expiresIn * 1000),
        orderId,
      };
    } catch (error) {
      await session.abortTransaction();
      this.logger.error("Error reserving stock:", error);
      throw error;
    } finally {
      session.endSession();
    }
  }

  async releaseStock(
    productId: string,
    quantity: number,
    orderId: string,
    reason = "Manual release",
  ): Promise<any> {
    const session = await this.productModel.db.startSession();
    session.startTransaction();

    try {
      const product = await this.productModel
        .findById(productId)
        .session(session);

      if (!product) {
        throw new Error("Product not found");
      }

      const releaseQuantity = Math.min(quantity, product.reservedQuantity);

      await this.productModel.updateOne(
        { _id: productId },
        { $inc: { reservedQuantity: -releaseQuantity } },
        { session },
      );

      await this.inventoryLogModel.create(
        [
          {
            productId,
            action: "release",
            quantity: releaseQuantity,
            previousReserved: product.reservedQuantity,
            newReserved: product.reservedQuantity - releaseQuantity,
            orderId,
            reason,
            auditInfo: {
              source: "system",
              correlationId: `release-${orderId}-${Date.now()}`,
            },
          },
        ],
        { session },
      );

      await session.commitTransaction();

      return {
        productId,
        quantityReleased: releaseQuantity,
        orderId,
      };
    } catch (error) {
      await session.abortTransaction();
      this.logger.error("Error releasing stock:", error);
      throw error;
    } finally {
      session.endSession();
    }
  }

  async checkAvailability(productId: string, quantity: number): Promise<any> {
    const product = await this.productModel.findById(productId).lean().exec();

    if (!product) {
      return {
        available: false,
        reason: "Product not found",
      };
    }

    if (product.status !== "active") {
      return {
        available: false,
        reason: `Product is ${product.status}`,
      };
    }

    const availableStock = product.stockQuantity - product.reservedQuantity;

    return {
      available: availableStock >= quantity,
      availableQuantity: availableStock,
      requestedQuantity: quantity,
      productStatus: product.status,
      inStock: availableStock > 0,
    };
  }

  // Simular latencia para chaos testing
  async simulateCatalogDelay(): Promise<void> {
    const delay = Math.floor(Math.random() * 2000) + 200; // 200ms - 2.2s
    await new Promise((resolve) => setTimeout(resolve, delay));

    // 3% de probabilidad de fallo simulado
    if (Math.random() < 0.03) {
      throw new Error("Product catalog service temporarily unavailable");
    }
  }

  // Métodos para análisis y reportes
  async getProductAnalytics(productId?: string): Promise<any> {
    const matchStage = productId
      ? { $match: { _id: productId } }
      : { $match: {} };

    const analytics = await this.productModel.aggregate([
      matchStage,
      {
        $group: {
          _id: null,
          totalProducts: { $sum: 1 },
          averagePrice: { $avg: "$price" },
          totalStockValue: {
            $sum: { $multiply: ["$price", "$stockQuantity"] },
          },
          averageRating: { $avg: "$rating.score" },
          lowStockProducts: {
            $sum: {
              $cond: [{ $lte: ["$stockQuantity", "$minStockLevel"] }, 1, 0],
            },
          },
          outOfStockProducts: {
            $sum: {
              $cond: [{ $eq: ["$stockQuantity", 0] }, 1, 0],
            },
          },
        },
      },
    ]);

    const categoryBreakdown = await this.productModel.aggregate([
      { $match: { status: "active" } },
      {
        $group: {
          _id: "$category",
          count: { $sum: 1 },
          averagePrice: { $avg: "$price" },
          totalStock: { $sum: "$stockQuantity" },
        },
      },
      { $sort: { count: -1 } },
    ]);

    return {
      summary: analytics[0] || {},
      categoryBreakdown,
    };
  }

  async getInventoryLogs(
    productId: string,
    limit = 50,
  ): Promise<InventoryLog[]> {
    return (await this.inventoryLogModel
      .find({ productId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean()
      .exec()) as InventoryLog[];
  }
}
