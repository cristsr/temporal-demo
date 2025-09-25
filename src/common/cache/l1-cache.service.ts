import { Injectable, Inject, Logger } from "@nestjs/common";
import { LRUCache } from "lru-cache";
import { CacheModuleOptions } from "../../config/cache.config";

export interface CacheEntry<T = any> {
  value: T;
  domain: string;
  createdAt: number;
  expiresAt: number;
}

@Injectable()
export class L1CacheService {
  private readonly logger = new Logger(L1CacheService.name);
  private readonly cache: LRUCache<string, CacheEntry>;

  constructor(
    @Inject("CACHE_OPTIONS") private readonly options: CacheModuleOptions,
  ) {
    this.cache = new LRUCache({
      max: this.options.l1Cache.max,
      ttl: this.options.l1Cache.ttl,
      allowStale: this.options.l1Cache.allowStale,
      updateAgeOnGet: this.options.l1Cache.updateAgeOnGet,
      dispose: (value, key) => {
        this.logger.debug(`L1 cache evicted key: ${key}`);
      },
    });

    this.logger.log(
      `L1 Cache initialized with max size: ${this.options.l1Cache.max}`,
    );
  }

  set<T>(key: string, value: T, domain: string, ttlMs?: number): void {
    const now = Date.now();
    const domainConfig = this.options.domains[domain];
    const effectiveTtl =
      ttlMs || domainConfig?.l1Ttl || this.options.l1Cache.ttl;

    const entry: CacheEntry<T> = {
      value,
      domain,
      createdAt: now,
      expiresAt: now + effectiveTtl,
    };

    this.cache.set(key, entry, {
      ttl: effectiveTtl,
    });

    this.logger.debug(
      `L1 cache SET: ${key} [domain: ${domain}, ttl: ${effectiveTtl}ms]`,
    );
  }

  get<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) {
      this.logger.debug(`L1 cache MISS: ${key}`);
      return null;
    }

    this.logger.debug(`L1 cache HIT: ${key} [domain: ${entry.domain}]`);
    return entry.value as T;
  }

  has(key: string): boolean {
    return this.cache.has(key);
  }

  delete(key: string): boolean {
    const deleted = this.cache.delete(key);
    if (deleted) {
      this.logger.debug(`L1 cache DEL: ${key}`);
    }
    return deleted;
  }

  isStale(key: string): boolean {
    const entry = this.cache.get(key);
    if (!entry) {
      return false;
    }

    const now = Date.now();
    const age = now - entry.createdAt;
    const domainConfig = this.options.domains[entry.domain];

    if (!domainConfig) {
      return false;
    }

    // Consider stale if it's older than 80% of its TTL
    const staleThreshold = domainConfig.l1Ttl * 0.8;
    return age > staleThreshold;
  }

  peek<T>(key: string): T | null {
    const entry = this.cache.peek(key);
    return entry ? (entry.value as T) : null;
  }

  clear(): void {
    this.cache.clear();
    this.logger.log("L1 cache cleared");
  }

  getStats() {
    return {
      size: this.cache.size,
      max: this.cache.max,
      calculatedSize: this.cache.calculatedSize,
      remainingTTL: (key: string) => this.cache.getRemainingTTL(key),
    };
  }

  // Get stale data if available (for stale-while-revalidate pattern)
  getStale<T>(key: string): T | null {
    // Try to get the value even if it's stale
    const entry = this.cache.peek(key);
    if (!entry) {
      return null;
    }

    const now = Date.now();
    if (now > entry.expiresAt) {
      this.logger.debug(`L1 cache STALE: ${key} [domain: ${entry.domain}]`);
      return entry.value as T;
    }

    return entry.value as T;
  }

  // Invalidate keys by pattern or domain
  invalidateByDomain(domain: string): number {
    let count = 0;
    const keysToDelete: string[] = [];

    // Iterate through all entries to find matching domain
    for (const [key, entry] of this.cache.entries()) {
      if (entry.domain === domain) {
        keysToDelete.push(key);
      }
    }

    // Delete the matching keys
    for (const key of keysToDelete) {
      this.cache.delete(key);
      count++;
    }

    this.logger.log(`L1 cache invalidated ${count} keys for domain: ${domain}`);
    return count;
  }

  invalidateByPattern(pattern: RegExp): number {
    let count = 0;
    const keysToDelete: string[] = [];

    for (const key of this.cache.keys()) {
      if (pattern.test(key)) {
        keysToDelete.push(key);
      }
    }

    for (const key of keysToDelete) {
      this.cache.delete(key);
      count++;
    }

    this.logger.log(
      `L1 cache invalidated ${count} keys matching pattern: ${pattern}`,
    );
    return count;
  }
}
