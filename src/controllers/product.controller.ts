import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseInterceptors,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiResponse, ApiQuery } from "@nestjs/swagger";

import { ProductService } from "../services/product.service";
import { CacheInterceptor } from "../interceptors/cache.interceptor";
import { MetricsInterceptor } from "../interceptors/metrics.interceptor";
import { Cache, CacheProfiles } from "../decorators/cache.decorator";

@ApiTags("products")
@Controller("products")
@UseInterceptors(CacheInterceptor, MetricsInterceptor)
export class ProductController {
  private readonly logger = new Logger(ProductController.name);

  constructor(private readonly productService: ProductService) {}

  @Get()
  @ApiOperation({ summary: "Get products with filtering and pagination" })
  @ApiQuery({ name: "category", required: false })
  @ApiQuery({ name: "search", required: false })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @Cache(CacheProfiles.ProductCatalog(["catalog", "search"]))
  async getProducts(
    @Query("category") category?: string,
    @Query("search") search?: string,
    @Query("priceMin") priceMin?: string,
    @Query("priceMax") priceMax?: string,
    @Query("inStock") inStock?: string,
    @Query("page") page: string = "1",
    @Query("limit") limit: string = "20",
  ) {
    try {
      // Simulate catalog service delay for chaos testing
      await this.productService.simulateCatalogDelay();

      const pageNum = Math.max(1, parseInt(page));
      const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
      const skip = (pageNum - 1) * limitNum;

      const filter = {
        category,
        search,
        priceMin: priceMin ? parseFloat(priceMin) : undefined,
        priceMax: priceMax ? parseFloat(priceMax) : undefined,
        inStock: inStock === "true",
        limit: limitNum,
        skip,
      };

      const result = await this.productService.findProducts(filter);

      return {
        success: true,
        data: result.products,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: result.total,
          totalPages: Math.ceil(result.total / limitNum),
          hasNext: pageNum * limitNum < result.total,
          hasPrev: pageNum > 1,
        },
        meta: {
          filters: filter,
          resultCount: result.products.length,
          cached: true, // This will be set by cache interceptor
        },
      };
    } catch (error) {
      this.logger.error("Error fetching products:", error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to fetch products",
          code: "PRODUCTS_FETCH_FAILED",
          details:
            process.env.NODE_ENV === "development" ? error.message : undefined,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("popular/trending")
  @ApiOperation({ summary: "Get trending/popular products" })
  @Cache(CacheProfiles.Long(["product", "trending", "popular"]))
  async getPopularProducts(@Query("limit") limit: string = "10") {
    try {
      const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
      const products = await this.productService.getPopularProducts(limitNum);

      return {
        success: true,
        data: products,
        meta: {
          count: products.length,
          type: "trending",
        },
      };
    } catch (error) {
      this.logger.error("Error fetching popular products:", error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to fetch popular products",
          code: "POPULAR_PRODUCTS_FETCH_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("categories/:category/featured")
  @ApiOperation({ summary: "Get featured products by category" })
  @Cache(CacheProfiles.Standard(["product", "featured"]))
  async getFeaturedByCategory(
    @Param("category") category: string,
    @Query("limit") limit: string = "12",
  ) {
    try {
      const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
      const products = []; /*await this.productService.getFeaturedProducts(
        category,
        limitNum,
      );*/

      return {
        success: true,
        data: products,
        meta: {
          category,
          count: products.length,
          type: "featured",
        },
      };
    } catch (error) {
      this.logger.error(
        `Error fetching featured products for category ${category}:`,
        error,
      );
      throw new HttpException(
        {
          success: false,
          error: "Failed to fetch featured products",
          code: "FEATURED_PRODUCTS_FETCH_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("inventory/low-stock")
  @ApiOperation({ summary: "Get products with low stock levels" })
  @Cache(CacheProfiles.Fast(["product", "inventory", "alert"]))
  async getLowStockProducts(@Query("threshold") threshold: string = "10") {
    try {
      const thresholdNum = Math.max(1, parseInt(threshold));
      const products = [];
      //await this.productService.getLowStockProducts(thresholdNum);

      return {
        success: true,
        data: products,
        meta: {
          threshold: thresholdNum,
          count: products.length,
          alert:
            products.length > 0
              ? `${products.length} products below threshold`
              : null,
        },
      };
    } catch (error) {
      this.logger.error("Error fetching low stock products:", error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to fetch low stock products",
          code: "LOW_STOCK_FETCH_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get("search/autocomplete")
  @ApiOperation({ summary: "Get search autocomplete suggestions" })
  @Cache(CacheProfiles.SearchResults(["search", "autocomplete"]))
  async getAutocomplete(
    @Query("q") query: string,
    @Query("limit") limit: string = "10",
  ) {
    try {
      if (!query || query.length < 2) {
        return {
          success: true,
          data: [],
          meta: { message: "Query too short" },
        };
      }

      const limitNum = Math.min(20, Math.max(1, parseInt(limit)));
      const suggestions = []; /*await this.productService.getSearchSuggestions(
        query,
        limitNum,
      );*/

      return {
        success: true,
        data: suggestions,
        meta: {
          query,
          count: suggestions.length,
        },
      };
    } catch (error) {
      this.logger.error("Error fetching autocomplete suggestions:", error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to fetch suggestions",
          code: "AUTOCOMPLETE_FETCH_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get(":id")
  @ApiOperation({ summary: "Get product by ID" })
  @Cache(CacheProfiles.Standard(["product"]))
  async getProduct(@Param("id") id: string) {
    try {
      const product = await this.productService.findProductById(id);

      if (!product) {
        throw new HttpException(
          {
            success: false,
            error: "Product not found",
            code: "PRODUCT_NOT_FOUND",
          },
          HttpStatus.NOT_FOUND,
        );
      }

      // Get related products
      const productId = (product as any)._id
        ? (product as any)._id.toString()
        : (product as any).id || id;

      const relatedProducts =
        []; /*await this.productService.getRelatedProducts(
        product.category,
        productId,
        4,
      );*/

      return {
        success: true,
        data: {
          product,
          relatedProducts,
        },
        meta: {
          hasRelated: relatedProducts.length > 0,
        },
      };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      this.logger.error(`Error fetching product ${id}:`, error);
      throw new HttpException(
        {
          success: false,
          error: "Failed to fetch product",
          code: "PRODUCT_FETCH_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post(":id/reserve-stock")
  @ApiOperation({ summary: "Reserve stock for a product" })
  async reserveStock(
    @Param("id") productId: string,
    @Body()
    reserveDto: { quantity: number; orderId: string; expiresIn?: number },
  ) {
    try {
      const { quantity, orderId, expiresIn = 1800 } = reserveDto; // 30 minutes default

      if (quantity <= 0) {
        throw new HttpException(
          {
            success: false,
            error: "Invalid quantity",
            code: "INVALID_QUANTITY",
          },
          HttpStatus.BAD_REQUEST,
        );
      }

      const result = await this.productService.reserveStock(
        productId,
        quantity,
        orderId,
        expiresIn,
      );

      return {
        success: true,
        data: result,
        message: "Stock reserved successfully",
      };
    } catch (error) {
      this.logger.error(
        `Error reserving stock for product ${productId}:`,
        error,
      );

      if (error.message.includes("insufficient stock")) {
        throw new HttpException(
          {
            success: false,
            error: "Insufficient stock available",
            code: "INSUFFICIENT_STOCK",
          },
          HttpStatus.CONFLICT,
        );
      }

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        {
          success: false,
          error: "Failed to reserve stock",
          code: "STOCK_RESERVATION_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post(":id/release-stock")
  @ApiOperation({ summary: "Release reserved stock for a product" })
  async releaseStock(
    @Param("id") productId: string,
    @Body() releaseDto: { quantity: number; orderId: string; reason?: string },
  ) {
    try {
      const { quantity, orderId, reason = "Manual release" } = releaseDto;

      const result = []; /*await this.productService.releaseStock(
        productId,
        quantity,
        orderId,
        reason,
      );*/

      return {
        success: true,
        data: result,
        message: "Stock released successfully",
      };
    } catch (error) {
      this.logger.error(
        `Error releasing stock for product ${productId}:`,
        error,
      );
      throw new HttpException(
        {
          success: false,
          error: "Failed to release stock",
          code: "STOCK_RELEASE_ERROR",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get(":id/availability")
  @ApiOperation({ summary: "Check product availability" })
  @Cache(CacheProfiles.Fast(["product", "availability"]))
  async checkAvailability(
    @Param("id") productId: string,
    @Query("quantity") quantity: string = "1",
  ) {
    try {
      const quantityNum = Math.max(1, parseInt(quantity));
      const availability = await this.productService.checkAvailability(
        productId,
        quantityNum,
      );

      return {
        success: true,
        data: availability,
      };
    } catch (error) {
      this.logger.error(
        `Error checking availability for product ${productId}:`,
        error,
      );
      throw new HttpException(
        {
          success: false,
          error: "Failed to check availability",
          code: "AVAILABILITY_CHECK_FAILED",
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
