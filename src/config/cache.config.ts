import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export interface CacheModuleOptions {
  redis: {
    clusterNodes: { host: string; port: number }[];
    options: {
      enableReadyCheck: boolean;
      maxRetriesPerRequest: number;
      enableOfflineQueue?: boolean;
      clusterRetryDelayOnFailover?: number;
      clusterRetryDelayOnClusterDown?: number;
      retryDelayOnFailover?: number;
      scaleReads?: string;
      redisOptions: {
        password?: string;
        family: number;
        keepAlive: number;
        maxRetriesPerRequest: number;
        connectTimeout?: number;
        lazyConnect?: boolean;
      };
    };
  };
  l1Cache: {
    max: number;
    ttl: number;
    allowStale: boolean;
    updateAgeOnGet: boolean;
  };
  domains: {
    [key: string]: {
      l1Ttl: number;
      l2Ttl: number;
      staleWhileRevalidate: boolean;
    };
  };
}

@Injectable()
export class CacheConfig {
  constructor(private configService: ConfigService) {}

  createCacheOptions(): CacheModuleOptions {
    // 📌 Leer nodos desde env, ej: "redis-node-1:7001,redis-node-2:7002,..."
    const redisClusterHosts = this.configService.get<string>(
      "REDIS_CLUSTER_HOSTS",
      "redis-node-1:7001,redis-node-2:7002,redis-node-3:7003",
    );

    // 📌 Parsear a objetos { host, port }
    const clusterNodes = redisClusterHosts.split(",").map((node) => {
      const [host, port] = node.trim().split(":");
      return { host, port: Number(port) };
    });

    return {
      redis: {
        clusterNodes,
        options: {
          enableReadyCheck: true,
          maxRetriesPerRequest: 6,
          enableOfflineQueue: true,
          redisOptions: {
            family: 4,
            keepAlive: 30000,
            maxRetriesPerRequest: 6,
            connectTimeout: 10000,
            lazyConnect: false,
          },
          clusterRetryDelayOnFailover: 100,
          clusterRetryDelayOnClusterDown: 300,
          retryDelayOnFailover: 100,
          scaleReads: "master",
        },
      },
      l1Cache: {
        max: 100000, // 100k keys max in L1
        ttl: 1000 * 60 * 2, // 2 minutes default TTL
        allowStale: true,
        updateAgeOnGet: true,
      },
      domains: {
        products: {
          l1Ttl: 1000 * 60 * 5, // 5 minutes
          l2Ttl: 1000 * 60 * 30, // 30 minutes
          staleWhileRevalidate: true,
        },
        customers: {
          l1Ttl: 1000 * 60 * 10,
          l2Ttl: 1000 * 60 * 60,
          staleWhileRevalidate: true,
        },
        inventory: {
          l1Ttl: 1000 * 30,
          l2Ttl: 1000 * 60 * 2,
          staleWhileRevalidate: true,
        },
        orders: {
          l1Ttl: 1000 * 60,
          l2Ttl: 1000 * 60 * 15,
          staleWhileRevalidate: false,
        },
        auth: {
          l1Ttl: 1000 * 60 * 5,
          l2Ttl: 1000 * 60 * 30,
          staleWhileRevalidate: true,
        },
      },
    };
  }
}
