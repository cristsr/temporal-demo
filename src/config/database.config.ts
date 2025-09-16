import { registerAs } from "@nestjs/config";

export const databaseConfig = registerAs("database", () => ({
  postgres: {
    host: process.env.POSTGRES_HOST || "localhost",
    port: parseInt(process.env.POSTGRES_PORT) || 5432,
    username: process.env.POSTGRES_USER || "temporal",
    password: process.env.POSTGRES_PASSWORD || "temporal",
    database: process.env.POSTGRES_DB || "resilience_lab",
    ssl:
      process.env.POSTGRES_SSL === "true"
        ? { rejectUnauthorized: false }
        : false,
    synchronize: process.env.NODE_ENV === "development",
    logging:
      process.env.NODE_ENV === "development" ? ["query", "error"] : ["error"],
    maxConnections: parseInt(process.env.POSTGRES_MAX_CONNECTIONS) || 20,
    acquireTimeout: parseInt(process.env.POSTGRES_ACQUIRE_TIMEOUT) || 60000,
    timeout: parseInt(process.env.POSTGRES_TIMEOUT) || 60000,
  },
  mongo: {
    host: process.env.MONGO_HOST || "localhost",
    port: parseInt(process.env.MONGO_PORT) || 27017,
    username: process.env.MONGO_USER || "admin",
    password: process.env.MONGO_PASSWORD || "admin123",
    database: process.env.MONGO_DB || "catalog",
    authSource: process.env.MONGO_AUTH_SOURCE || "admin",
    ssl: process.env.MONGO_SSL === "true",
    replicaSet: process.env.MONGO_REPLICA_SET,
    maxPoolSize: parseInt(process.env.MONGO_MAX_POOL_SIZE) || 10,
    minPoolSize: parseInt(process.env.MONGO_MIN_POOL_SIZE) || 2,
    maxIdleTimeMS: parseInt(process.env.MONGO_MAX_IDLE_TIME) || 30000,
    serverSelectionTimeoutMS:
      parseInt(process.env.MONGO_SERVER_SELECTION_TIMEOUT) || 5000,
    socketTimeoutMS: parseInt(process.env.MONGO_SOCKET_TIMEOUT) || 45000,
    connectTimeoutMS: parseInt(process.env.MONGO_CONNECT_TIMEOUT) || 10000,
  },
  redis: {
    hosts: process.env.REDIS_CLUSTER_HOSTS?.split(",") || [
      "localhost:7001",
      "localhost:7002",
      "localhost:7003",
    ],
    password: process.env.REDIS_PASSWORD,
    keyPrefix: process.env.REDIS_KEY_PREFIX || "resilience:",
    db: parseInt(process.env.REDIS_DB) || 0,
    connectTimeout: parseInt(process.env.REDIS_CONNECT_TIMEOUT) || 5000,
    lazyConnect: true,
    maxRetriesPerRequest: parseInt(process.env.REDIS_MAX_RETRIES) || 3,
    retryDelayOnFailover: parseInt(process.env.REDIS_RETRY_DELAY) || 100,
    enableOfflineQueue: false,
    slotsRefreshTimeout:
      parseInt(process.env.REDIS_SLOTS_REFRESH_TIMEOUT) || 10000,
    maxRedirections: parseInt(process.env.REDIS_MAX_REDIRECTIONS) || 3,
  },
  temporal: {
    host: process.env.TEMPORAL_HOST || "localhost",
    port: parseInt(process.env.TEMPORAL_PORT) || 7233,
    namespace: process.env.TEMPORAL_NAMESPACE || "default",
    taskQueue: process.env.TEMPORAL_TASK_QUEUE || "resilience-queue",
    tls: process.env.TEMPORAL_TLS === "true",
    identity: process.env.TEMPORAL_IDENTITY || "resilience-worker",
  },
}));
