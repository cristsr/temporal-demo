import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { LRUCache } from 'lru-cache';

interface CacheEntry {
  value: string;
  ttl: number;
  createdAt: number;
}

@Injectable()
export class MemoryCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(MemoryCacheService.name);
  private readonly cache: LRUCache<string, CacheEntry>;

  constructor() {
    this.cache = new LRUCache<string, CacheEntry>({
      max: 10000, // Max 10k entries
      maxSize: 50 * 1024 * 1024, // Max 50MB
      sizeCalculation: (value) => {
        return JSON.stringify(value).length;
      },
      ttl: 1000 * 60 * 60, // Default 1 hour TTL
      allowStale: false,
      updateAgeOnGet: true,
      updateAgeOnHas: false,
    });

    this.logger.log('Memory cache service initialized');
  }

  async get(key: string): Promise<string | null> {
    try {
      const entry = this.cache.get(key);
      if (!entry) {
        this.logger.debug(`Memory cache MISS: ${key}`);
        return null;
      }

      // Check if entry is expired
      if (Date.now() > entry.createdAt + entry.ttl) {
        this.cache.delete(key);
        this.logger.debug(`Memory cache EXPIRED: ${key}`);
        return null;
      }

      this.logger.debug(`Memory cache HIT: ${key}`);
      return entry.value;
    } catch (error) {
      this.logger.error(`Memory cache GET error for key ${key}:`, error.message || error);
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<'OK'> {
    try {
      const ttlMs = ttlSeconds ? ttlSeconds * 1000 : 60 * 60 * 1000; // Default 1 hour
      const entry: CacheEntry = {
        value,
        ttl: ttlMs,
        createdAt: Date.now(),
      };

      this.cache.set(key, entry, { ttl: ttlMs });
      this.logger.debug(`Memory cache SET: ${key} (TTL: ${ttlSeconds}s)`);
      return 'OK';
    } catch (error) {
      this.logger.error(`Memory cache SET error for key ${key}:`, error.message || error);
      throw error;
    }
  }

  async del(key: string): Promise<number> {
    try {
      const existed = this.cache.has(key);
      this.cache.delete(key);
      this.logger.debug(`Memory cache DEL: ${key}`);
      return existed ? 1 : 0;
    } catch (error) {
      this.logger.error(`Memory cache DEL error for key ${key}:`, error.message || error);
      return 0;
    }
  }

  async exists(key: string): Promise<number> {
    try {
      const entry = this.cache.get(key);
      if (!entry) {
        return 0;
      }

      // Check if entry is expired
      if (Date.now() > entry.createdAt + entry.ttl) {
        this.cache.delete(key);
        return 0;
      }

      return 1;
    } catch (error) {
      this.logger.error(`Memory cache EXISTS error for key ${key}:`, error.message || error);
      return 0;
    }
  }

  // Get cache statistics
  getStats() {
    return {
      size: this.cache.size,
      calculatedSize: this.cache.calculatedSize,
      max: this.cache.max,
      maxSize: this.cache.maxSize,
      remainingTTL: this.cache.getRemainingTTL,
    };
  }

  // Clear all cache entries
  clear(): void {
    this.cache.clear();
    this.logger.log('Memory cache cleared');
  }

  onModuleDestroy() {
    this.clear();
    this.logger.log('Memory cache service destroyed');
  }
}