import { createHash, createHmac } from "crypto";
import { CacheOptions } from "../decorators/cache.decorator";

export interface KeyGenerationOptions {
  includeHeaders?: string[];
  excludeQueryParams?: string[];
  includeBody?: boolean;
  includeUser?: boolean;
  caseSensitive?: boolean;
  customSalt?: string;
  hashLongKeys?: boolean;
  hashThreshold?: number;
}

export interface KeyAnalysis {
  pattern: string;
  isUserSpecific: boolean;
  hasQueryParams: boolean;
  hasBody: boolean;
  hasHeaders: boolean;
  estimatedSize: number;
  complexity: "simple" | "medium" | "complex";
}

export class CacheKeyUtil {
  private readonly separator = ":";
  private readonly maxKeyLength = 250; // Redis key length limit
  private readonly defaultHashAlgorithm = "sha256";
  private readonly keyStats = new Map<
    string,
    { hits: number; lastUsed: number }
  >();

  // Track key patterns for analytics
  private readonly patternStats = new Map<
    string,
    {
      count: number;
      avgSize: number;
      hitRate: number;
    }
  >();

  constructor(private readonly globalSalt?: string) {}

  generateKey(
    request: any,
    options: CacheOptions,
    keyOptions: KeyGenerationOptions = {},
  ): string {
    // Use custom key generator if provided
    if (options.keyGenerator) {
      const customKey = options.keyGenerator(request);
      return this.processGeneratedKey(customKey, keyOptions);
    }

    // Build key components systematically
    const components = this.buildKeyComponents(request, options, keyOptions);

    // Join components and process
    let key = components.join(this.separator);

    // Apply post-processing
    key = this.processGeneratedKey(key, keyOptions);

    // Update statistics
    this.updateKeyStats(key);

    return key;
  }

  private buildKeyComponents(
    request: any,
    options: CacheOptions,
    keyOptions: KeyGenerationOptions,
  ): string[] {
    const components: string[] = [];

    // 1. Method (always include)
    components.push(
      this.sanitizeComponent(request.method?.toLowerCase() || "get"),
    );

    // 2. Route path (normalized)
    const path = this.normalizePath(request.route?.path || request.url);
    components.push(path);

    // 3. Path parameters (from route params)
    if (request.params && Object.keys(request.params).length > 0) {
      const paramsString = this.serializeParams(request.params);
      if (paramsString) {
        components.push("params", paramsString);
      }
    }

    // 4. Query parameters (sorted and filtered)
    if (request.query && Object.keys(request.query).length > 0) {
      const queryString = this.serializeQuery(
        request.query,
        keyOptions.excludeQueryParams,
      );
      if (queryString) {
        components.push("q", queryString);
      }
    }

    // 5. Request body (for POST/PUT/PATCH)
    if (
      keyOptions.includeBody !== false &&
      request.body &&
      this.shouldIncludeBody(request)
    ) {
      const bodyHash = this.hashObject(request.body, "body");
      components.push("b", bodyHash);
    }

    // 6. Specific headers (if specified)
    if (options.vary && options.vary.length > 0) {
      const headerHash = this.hashHeaders(request.headers, options.vary);
      if (headerHash) {
        components.push("h", headerHash);
      }
    }

    // 7. Custom headers (if specified in keyOptions)
    if (keyOptions.includeHeaders && keyOptions.includeHeaders.length > 0) {
      const customHeaderHash = this.hashHeaders(
        request.headers,
        keyOptions.includeHeaders,
      );
      if (customHeaderHash) {
        components.push("ch", customHeaderHash);
      }
    }

    // 8. User context (if available and requested)
    if (keyOptions.includeUser !== false && request.user?.id) {
      components.push("u", this.sanitizeComponent(request.user.id));
    }

    // 9. Tenant/organization context (if available)
    if (request.tenant?.id) {
      components.push("t", this.sanitizeComponent(request.tenant.id));
    }

    // 10. API version (if available)
    if (request.version || request.headers["api-version"]) {
      const version = request.version || request.headers["api-version"];
      components.push("v", this.sanitizeComponent(version));
    }

    return components;
  }

  private processGeneratedKey(
    key: string,
    options: KeyGenerationOptions,
  ): string {
    // Apply case sensitivity option
    if (!options.caseSensitive) {
      key = key.toLowerCase();
    }

    // Sanitize the key
    key = this.sanitizeKey(key);

    // Handle long keys
    if (
      key.length > this.maxKeyLength ||
      (options.hashLongKeys && key.length > (options.hashThreshold || 100))
    ) {
      key = this.shortenKey(key, options.customSalt);
    }

    return key;
  }

  private normalizePath(path: string): string {
    return path
      .replace(/^\/+|\/+$/g, "") // Remove leading/trailing slashes
      .replace(/\/+/g, "/") // Collapse multiple slashes
      .replace(/[^a-zA-Z0-9\/_-]/g, "_") // Replace invalid characters
      .replace(/_{2,}/g, "_") // Collapse multiple underscores
      .toLowerCase();
  }

  private serializeParams(params: Record<string, any>): string {
    // Sort keys for consistency
    const sortedKeys = Object.keys(params).sort();
    const pairs = sortedKeys
      .filter((key) => params[key] !== undefined && params[key] !== null)
      .map((key) => `${key}=${this.sanitizeComponent(String(params[key]))}`);

    return pairs.join("&");
  }

  private serializeQuery(
    query: Record<string, any>,
    excludeParams: string[] = [],
  ): string {
    if (!query || typeof query !== "object") {
      return "";
    }

    // Filter out excluded parameters
    const filteredQuery = Object.keys(query)
      .filter((key) => !excludeParams.includes(key))
      .reduce(
        (obj, key) => {
          obj[key] = query[key];
          return obj;
        },
        {} as Record<string, any>,
      );

    // Sort keys for consistent hashing
    const sortedKeys = Object.keys(filteredQuery).sort();
    const pairs = sortedKeys
      .filter(
        (key) =>
          filteredQuery[key] !== undefined && filteredQuery[key] !== null,
      )
      .map((key) => {
        const value = Array.isArray(filteredQuery[key])
          ? filteredQuery[key].sort().join(",")
          : String(filteredQuery[key]);
        return `${key}=${encodeURIComponent(value)}`;
      });

    const queryString = pairs.join("&");

    // Hash if too long
    if (queryString.length > 100) {
      return this.hashString(queryString, "query");
    }

    return queryString;
  }

  private hashHeaders(
    headers: Record<string, any>,
    headerNames: string[],
  ): string {
    const headerValues = headerNames
      .map((name) => {
        const value = headers[name.toLowerCase()] || "";
        return `${name}:${value}`;
      })
      .filter((pair) => pair.split(":")[1]) // Only include headers with values
      .sort();

    if (headerValues.length === 0) return "";

    return this.hashString(headerValues.join(","), "headers");
  }

  private shouldIncludeBody(request: any): boolean {
    const method = request.method?.toLowerCase();
    return (
      ["post", "put", "patch"].includes(method) &&
      request.body &&
      typeof request.body === "object"
    );
  }

  private hashObject(obj: any, context: string = "object"): string {
    try {
      // Create a deterministic string representation
      const jsonString = JSON.stringify(obj, Object.keys(obj).sort());
      return this.hashString(jsonString, context);
    } catch (error) {
      // Fallback for circular references or other JSON issues
      return this.hashString(String(obj), context);
    }
  }

  private hashString(str: string, context: string = "string"): string {
    const hash = createHash(this.defaultHashAlgorithm);

    // Add global salt if available
    if (this.globalSalt) {
      hash.update(this.globalSalt);
    }

    // Add context for namespace separation
    hash.update(`${context}:`);
    hash.update(str);

    return hash.digest("hex").substring(0, 16); // Use first 16 characters
  }

  private shortenKey(key: string, customSalt?: string): string {
    const hash = customSalt
      ? createHmac(this.defaultHashAlgorithm, customSalt)
          .update(key)
          .digest("hex")
          .substring(0, 16)
      : this.hashString(key, "shorten");

    // Keep some readable prefix
    const readablePrefix = key.substring(
      0,
      Math.min(50, this.maxKeyLength - hash.length - 1),
    );
    return `${readablePrefix}_${hash}`;
  }

  private sanitizeComponent(component: string): string {
    return component
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
  }

  private sanitizeKey(key: string): string {
    return key
      .replace(/[^a-zA-Z0-9:_-]/g, "_") // Replace invalid characters
      .replace(/_+/g, "_") // Collapse multiple underscores
      .replace(/^_+|_+$/g, "") // Remove leading/trailing underscores
      .replace(/:+/g, ":") // Collapse multiple colons
      .replace(/^:+|:+$/g, ""); // Remove leading/trailing colons
  }

  private updateKeyStats(key: string): void {
    const pattern = this.extractPattern(key);
    const now = Date.now();

    // Update key-specific stats
    const keyStats = this.keyStats.get(key) || { hits: 0, lastUsed: 0 };
    keyStats.hits++;
    keyStats.lastUsed = now;
    this.keyStats.set(key, keyStats);

    // Update pattern stats
    const patternStats = this.patternStats.get(pattern) || {
      count: 0,
      avgSize: 0,
      hitRate: 0,
    };
    patternStats.count++;
    patternStats.avgSize =
      (patternStats.avgSize * (patternStats.count - 1) + key.length) /
      patternStats.count;
    this.patternStats.set(pattern, patternStats);

    // Cleanup old stats periodically
    if (this.keyStats.size > 10000) {
      this.cleanupOldStats();
    }
  }

  private cleanupOldStats(): void {
    const oneHourAgo = Date.now() - 60 * 60 * 1000;

    for (const [key, stats] of this.keyStats.entries()) {
      if (stats.lastUsed < oneHourAgo) {
        this.keyStats.delete(key);
      }
    }
  }

  // ===== PUBLIC UTILITY METHODS =====

  extractPattern(key: string): string {
    // Extract pattern from key for metrics and analysis
    const parts = key.split(this.separator);
    if (parts.length >= 2) {
      return `${parts[0]}:${parts[1]}`;
    }
    return parts[0] || "unknown";
  }

  analyzeKey(key: string): KeyAnalysis {
    const parts = key.split(this.separator);

    return {
      pattern: this.extractPattern(key),
      isUserSpecific: key.includes(`${this.separator}u${this.separator}`),
      hasQueryParams: key.includes(`${this.separator}q${this.separator}`),
      hasBody: key.includes(`${this.separator}b${this.separator}`),
      hasHeaders:
        key.includes(`${this.separator}h${this.separator}`) ||
        key.includes(`${this.separator}ch${this.separator}`),
      estimatedSize: key.length,
      complexity:
        parts.length <= 3 ? "simple" : parts.length <= 6 ? "medium" : "complex",
    };
  }

  // Validation methods
  isValidKey(key: string): boolean {
    if (!key || key.length === 0) return false;
    if (key.length > this.maxKeyLength) return false;

    // Check for invalid characters
    const invalidChars = /[^a-zA-Z0-9:_-]/;
    return !invalidChars.test(key);
  }

  validateKeyOptions(options: KeyGenerationOptions): string[] {
    const errors: string[] = [];

    if (
      options.hashThreshold &&
      (options.hashThreshold < 10 || options.hashThreshold > 1000)
    ) {
      errors.push("hashThreshold must be between 10 and 1000");
    }

    if (
      options.excludeQueryParams &&
      !Array.isArray(options.excludeQueryParams)
    ) {
      errors.push("excludeQueryParams must be an array");
    }

    if (options.includeHeaders && !Array.isArray(options.includeHeaders)) {
      errors.push("includeHeaders must be an array");
    }

    return errors;
  }

  // Specialized key generators
  generateProductKey(
    productId: string,
    options: { includeVariant?: string; includePrice?: boolean } = {},
  ): string {
    const components = ["product", this.sanitizeComponent(productId)];

    if (options.includeVariant) {
      components.push(
        "variant",
        this.sanitizeComponent(options.includeVariant),
      );
    }

    if (options.includePrice) {
      components.push("pricing");
    }

    return components.join(this.separator);
  }

  generateOrderKey(
    orderId: string,
    options: { includeUser?: string; includeStatus?: string } = {},
  ): string {
    const components = ["order", this.sanitizeComponent(orderId)];

    if (options.includeUser) {
      components.push("user", this.sanitizeComponent(options.includeUser));
    }

    if (options.includeStatus) {
      components.push("status", this.sanitizeComponent(options.includeStatus));
    }

    return components.join(this.separator);
  }

  generateSearchKey(
    query: string,
    filters: Record<string, any> = {},
    options: { includePagination?: boolean; includeSort?: string } = {},
  ): string {
    const components = ["search"];

    // Hash the query for consistent keys
    components.push(
      this.hashString(query.toLowerCase().trim(), "search_query"),
    );

    // Add filters if present
    if (Object.keys(filters).length > 0) {
      const filterHash = this.hashObject(filters, "search_filters");
      components.push("filters", filterHash);
    }

    // Add sort if specified
    if (options.includeSort) {
      components.push("sort", this.sanitizeComponent(options.includeSort));
    }

    return components.join(this.separator);
  }

  generateAggregationKey(
    type: string,
    params: Record<string, any>,
    timeWindow?: { start: Date; end: Date },
  ): string {
    const components = ["agg", this.sanitizeComponent(type)];

    // Add parameters hash
    components.push(this.hashObject(params, "agg_params"));

    // Add time window if specified
    if (timeWindow) {
      const timeHash = this.hashString(
        `${timeWindow.start.getTime()}-${timeWindow.end.getTime()}`,
        "time_window",
      );
      components.push("time", timeHash);
    }

    return components.join(this.separator);
  }

  generateUserSpecificKey(
    userId: string,
    resource: string,
    resourceId?: string,
  ): string {
    const components = [
      "user",
      this.sanitizeComponent(userId),
      this.sanitizeComponent(resource),
    ];

    if (resourceId) {
      components.push(this.sanitizeComponent(resourceId));
    }

    return components.join(this.separator);
  }

  // Analytics and monitoring
  getKeyStatistics(): {
    totalKeys: number;
    patterns: Array<{ pattern: string; count: number; avgSize: number }>;
    topKeys: Array<{ key: string; hits: number; lastUsed: Date }>;
  } {
    // Get pattern statistics
    const patterns = Array.from(this.patternStats.entries())
      .map(([pattern, stats]) => ({
        pattern,
        count: stats.count,
        avgSize: Math.round(stats.avgSize),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 20);

    // Get top keys by usage
    const topKeys = Array.from(this.keyStats.entries())
      .map(([key, stats]) => ({
        key: key.length > 50 ? key.substring(0, 47) + "..." : key,
        hits: stats.hits,
        lastUsed: new Date(stats.lastUsed),
      }))
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 10);

    return {
      totalKeys: this.keyStats.size,
      patterns,
      topKeys,
    };
  }

  clearStatistics(): void {
    this.keyStats.clear();
    this.patternStats.clear();
  }
}
