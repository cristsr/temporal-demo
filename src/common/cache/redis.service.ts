import { Injectable, Inject, Logger, OnModuleDestroy } from "@nestjs/common";
import { Cluster, Redis } from "ioredis";
import { CacheModuleOptions } from "../../config/cache.config";

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | Cluster;
  private subscriberClient: Redis | Cluster;

  constructor(
    @Inject("CACHE_OPTIONS") private readonly options: CacheModuleOptions,
  ) {
    this.initializeRedis();
  }

  private initializeRedis(): void {
    try {
      // Initialize main client for regular operations
      this.client = this.createRedisClient("main");

      // Initialize separate client for pub/sub operations
      this.subscriberClient = this.createRedisClient("subscriber");
    } catch (error) {
      this.logger.error("Failed to initialize Redis:", error);
      throw error;
    }
  }

  private createRedisClient(clientType: string): Redis | Cluster {
    this.logger.log(
      `Creating Redis ${clientType} client with ${this.options.redis.clusterNodes.length} nodes: ${this.options.redis.clusterNodes.map(n => `${n.host}:${n.port}`).join(", ")}`,
    );

    // Check if it's a single node or cluster setup
    if (this.options.redis.clusterNodes.length === 1) {
      // Single Redis instance
      const { host, port } = this.options.redis.clusterNodes[0];
      this.logger.log(`Creating single Redis instance client: ${host}:${port}`);

      const redisOptions = {
        host,
        port,
        family: this.options.redis.options.redisOptions.family,
        keepAlive: this.options.redis.options.redisOptions.keepAlive,
        maxRetriesPerRequest:
          this.options.redis.options.redisOptions.maxRetriesPerRequest,
        connectTimeout:
          this.options.redis.options.redisOptions.connectTimeout || 10000,
        lazyConnect: true,
      };

      const client = new Redis(redisOptions);

      client.on("connect", () => {
        this.logger.log(`Redis ${clientType} client connected successfully`);
      });

      client.on("error", (error) => {
        this.logger.error(
          `Redis ${clientType} client connection error:`,
          error,
        );
      });

      client.on("ready", () => {
        this.logger.log(`Redis ${clientType} client is ready`);
      });

      client.on("reconnecting", () => {
        this.logger.warn(`Redis ${clientType} client reconnecting...`);
      });

      return client;
    } else {
      // Cluster setup
      const clusterNodes = this.options.redis.clusterNodes.map((node) => {
        const { host, port } = node;
        return { host, port };
      });

      this.logger.log(
        `Creating Redis cluster client with nodes:`,
        clusterNodes,
      );

      const clusterOptions = {
        enableReadyCheck: this.options.redis.options.enableReadyCheck,
        enableOfflineQueue: this.options.redis.options.enableOfflineQueue,
        maxRetriesPerRequest: this.options.redis.options.maxRetriesPerRequest,
        clusterRetryDelayOnFailover:
          this.options.redis.options.clusterRetryDelayOnFailover || 100,
        clusterRetryDelayOnClusterDown:
          this.options.redis.options.clusterRetryDelayOnClusterDown || 300,
        retryDelayOnFailover:
          this.options.redis.options.retryDelayOnFailover || 100,
        scaleReads: "master" as "master",
        redisOptions: {
          ...this.options.redis.options.redisOptions,
          lazyConnect: true,
        },
      };

      const client = new Cluster(clusterNodes, clusterOptions);

      client.on("connect", () => {
        this.logger.log(
          `Redis cluster ${clientType} client connected successfully`,
        );
      });

      client.on("error", (error) => {
        this.logger.error(
          `Redis cluster ${clientType} client connection error:`,
          error,
        );
      });

      client.on("ready", () => {
        this.logger.log(`Redis cluster ${clientType} client is ready`);
      });

      client.on("reconnecting", () => {
        this.logger.warn(`Redis cluster ${clientType} client reconnecting...`);
      });

      client.on("node error", (error, node) => {
        this.logger.error(
          `Redis cluster ${clientType} node error on ${node.host}:${node.port}:`,
          error,
        );
      });

      return client;
    }
  }

  async get(key: string): Promise<string | null> {
    try {
      this.logger.debug(`Redis GET attempt for key: ${key}`);
      const result = await this.client.get(key);
      this.logger.debug(
        `Redis GET result for key ${key}: ${result ? "FOUND" : "NOT_FOUND"}`,
      );
      return result;
    } catch (error) {
      this.logger.error(
        `Redis GET error for key ${key}:`,
        error.message || error,
      );
      throw error;
    }
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<"OK"> {
    try {
      if (ttlSeconds) {
        return await this.client.setex(key, ttlSeconds, value);
      }
      return await this.client.set(key, value);
    } catch (error) {
      this.logger.error(`Redis SET error for key ${key}:`, error);
      throw error;
    }
  }

  async del(key: string): Promise<number> {
    try {
      return await this.client.del(key);
    } catch (error) {
      this.logger.error(`Redis DEL error for key ${key}:`, error);
      throw error;
    }
  }

  async exists(key: string): Promise<number> {
    try {
      return await this.client.exists(key);
    } catch (error) {
      this.logger.error(`Redis EXISTS error for key ${key}:`, error);
      throw error;
    }
  }

  async publish(channel: string, message: string): Promise<number> {
    try {
      return await this.client.publish(channel, message);
    } catch (error) {
      this.logger.error(`Redis PUBLISH error for channel ${channel}:`, error);
      throw error;
    }
  }

  async subscribe(
    channel: string,
    callback: (message: string) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        // Check if subscriber client is ready
        if (
          this.subscriberClient.status !== "ready" &&
          this.subscriberClient.status !== "connect"
        ) {
          // Wait for client to be ready
          const readyHandler = () => {
            this.performSubscription(channel, callback);
            resolve();
          };

          const errorHandler = (error: any) => {
            this.logger.error(
              `Redis subscriber client error during subscribe to ${channel}:`,
              error,
            );
            reject(error);
          };

          this.subscriberClient.once("ready", readyHandler);
          this.subscriberClient.once("error", errorHandler);

          // Cleanup handlers after timeout
          setTimeout(() => {
            this.subscriberClient.removeListener("ready", readyHandler);
            this.subscriberClient.removeListener("error", errorHandler);
            reject(
              new Error(`Redis subscription timeout for channel ${channel}`),
            );
          }, 10000); // 10 second timeout
        } else {
          // Client is ready, perform subscription immediately
          this.performSubscription(channel, callback);
          resolve();
        }
      } catch (error) {
        this.logger.error(
          `Redis SUBSCRIBE error for channel ${channel}:`,
          error,
        );
        reject(error);
      }
    });
  }

  private performSubscription(
    channel: string,
    callback: (message: string) => void,
  ): void {
    this.subscriberClient.subscribe(channel);
    this.subscriberClient.on("message", (receivedChannel, message) => {
      if (receivedChannel === channel) {
        callback(message);
      }
    });
    this.logger.debug(`Redis subscribed to channel: ${channel}`);
  }

  async mget(keys: string[]): Promise<(string | null)[]> {
    try {
      return await this.client.mget(...keys);
    } catch (error) {
      this.logger.error(`Redis MGET error for keys ${keys.join(", ")}:`, error);
      throw error;
    }
  }

  async mset(keyValuePairs: Record<string, string>): Promise<"OK"> {
    try {
      const args = Object.entries(keyValuePairs).flat();
      return await this.client.mset(...args);
    } catch (error) {
      this.logger.error("Redis MSET error:", error);
      throw error;
    }
  }

  async eval(script: string, keys: string[], args: string[]): Promise<any> {
    try {
      return await this.client.eval(script, keys.length, ...keys, ...args);
    } catch (error) {
      this.logger.error("Redis EVAL error:", error);
      throw error;
    }
  }

  // Distributed lock implementation
  async acquireLock(
    key: string,
    ttlMs: number,
    value: string = "locked",
  ): Promise<boolean> {
    try {
      const result = await this.client.set(key, value, "PX", ttlMs, "NX");
      return result === "OK";
    } catch (error) {
      this.logger.error(`Redis acquire lock error for key ${key}:`, error);
      return false;
    }
  }

  async releaseLock(key: string, value: string): Promise<boolean> {
    const script = `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("del", KEYS[1])
      else
        return 0
      end
    `;
    try {
      const result = await this.eval(script, [key], [value]);
      return result === 1;
    } catch (error) {
      this.logger.error(`Redis release lock error for key ${key}:`, error);
      return false;
    }
  }

  getClient(): Redis | Cluster {
    return this.client;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.disconnect();
      this.logger.log("Redis main client disconnected");
    }
    if (this.subscriberClient) {
      await this.subscriberClient.disconnect();
      this.logger.log("Redis subscriber client disconnected");
    }
  }
}
