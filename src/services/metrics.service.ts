import { Injectable, Logger } from "@nestjs/common";
import {
  makeCounterProvider,
  makeGaugeProvider,
  makeHistogramProvider,
  makeSummaryProvider,
} from "@willsoto/nestjs-prometheus";
import { Counter, Gauge, Histogram, Summary, register } from "prom-client";

export interface MetricsSnapshot {
  timestamp: Date;
  httpRequests: {
    total: number;
    errors: number;
    successRate: number;
    averageResponseTime: number;
    p95ResponseTime: number;
  };
  cache: {
    hitRatio: number;
    localCacheSize: number;
    operations: number;
    errors: number;
  };
  database: {
    connections: number;
    queriesPerSecond: number;
    averageQueryTime: number;
  };
  circuitBreakers: {
    open: number;
    halfOpen: number;
    closed: number;
  };
  system: {
    memoryUsage: number;
    cpuUsage: number;
    uptime: number;
  };
}

@Injectable()
export class MetricsService {
  private readonly logger = new Logger(MetricsService.name);
  private readonly snapshots: MetricsSnapshot[] = [];
  private readonly maxSnapshots = 1000; // Mantener últimas 1000 métricas

  // Contadores personalizados
  private readonly customCounters = new Map<string, Counter<string>>();
  private readonly customGauges = new Map<string, Gauge<string>>();
  private readonly customHistograms = new Map<string, Histogram<string>>();

  constructor() {
    this.setupDefaultMetrics();
    this.startMetricsCollection();
  }

  private setupDefaultMetrics(): void {
    // Métricas HTTP
    this.createCounter("http_requests_total", "Total HTTP requests", [
      "method",
      "route",
      "status",
    ]);
    this.createHistogram(
      "http_request_duration_seconds",
      "HTTP request duration",
      ["method", "route"],
      {
        buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5],
      },
    );

    // Métricas de base de datos
    this.createGauge(
      "database_connections_active",
      "Active database connections",
      ["database"],
    );
    this.createCounter("database_queries_total", "Total database queries", [
      "database",
      "operation",
    ]);
    this.createHistogram(
      "database_query_duration_seconds",
      "Database query duration",
      ["database", "operation"],
    );

    // Métricas de cache
    this.createCounter("cache_operations_total", "Cache operations", [
      "operation",
      "result",
    ]);
    this.createGauge("cache_size", "Cache size", ["type"]);
    this.createCounter("cache_invalidations_total", "Cache invalidations", [
      "tag",
    ]);

    // Métricas de circuit breaker
    this.createGauge("circuit_breaker_state", "Circuit breaker state", [
      "name",
    ]);
    this.createCounter(
      "circuit_breaker_events_total",
      "Circuit breaker events",
      ["name", "event"],
    );

    // Métricas de retry
    this.createCounter("retry_attempts_total", "Retry attempts", ["operation"]);
    this.createHistogram("retry_delay_seconds", "Retry delays", ["operation"]);

    // Métricas de sistema
    this.createGauge("nodejs_memory_usage_bytes", "Node.js memory usage", [
      "type",
    ]);
    this.createGauge("nodejs_active_handles", "Active handles");
    this.createGauge("nodejs_active_requests", "Active requests");
    this.createGauge("service_status", "Service health status", ["service"]);
    this.createHistogram(
      "service_check_latency",
      "Service health check latency",
      ["service"],
      { buckets: [0.01, 0.05, 0.1, 0.5, 1, 2, 5] },
    );
  }

  private startMetricsCollection(): void {
    // Recopilar métricas cada 30 segundos
    setInterval(() => {
      this.collectMetricsSnapshot();
    }, 30000);

    // Limpiar snapshots antiguos cada 5 minutos
    setInterval(
      () => {
        this.cleanupOldSnapshots();
      },
      5 * 60 * 1000,
    );

    // Actualizar métricas de sistema cada 10 segundos
    setInterval(() => {
      this.updateSystemMetrics();
    }, 10000);
  }

  // ===== MÉTODOS PÚBLICOS PARA CREAR MÉTRICAS =====

  createCounter(
    name: string,
    help: string,
    labelNames: string[] = [],
  ): Counter<string> {
    if (this.customCounters.has(name)) {
      return this.customCounters.get(name)!;
    }

    const counter = new Counter({
      name,
      help,
      labelNames,
    });

    this.customCounters.set(name, counter);
    return counter;
  }

  createGauge(
    name: string,
    help: string,
    labelNames: string[] = [],
  ): Gauge<string> {
    if (this.customGauges.has(name)) {
      return this.customGauges.get(name)!;
    }

    const gauge = new Gauge({
      name,
      help,
      labelNames,
    });

    this.customGauges.set(name, gauge);
    return gauge;
  }

  createHistogram(
    name: string,
    help: string,
    labelNames: string[] = [],
    options: { buckets?: number[] } = {},
  ): Histogram<string> {
    if (this.customHistograms.has(name)) {
      return this.customHistograms.get(name)!;
    }

    const histogram = new Histogram({
      name,
      help,
      labelNames,
      buckets: options?.buckets ?? [],
    });

    this.customHistograms.set(name, histogram);
    return histogram;
  }

  // ===== MÉTODOS PARA INCREMENTAR MÉTRICAS =====

  incrementCounter(
    name: string,
    labels?: Record<string, string>,
    value = 1,
  ): void {
    const counter = this.customCounters.get(name);
    if (counter) {
      if (labels) {
        counter.inc(labels, value);
      } else {
        counter.inc(value);
      }
    } else {
      this.logger.warn(`Counter ${name} not found`);
    }
  }

  setGauge(name: string, value: number, labels?: Record<string, string>): void {
    const gauge = this.customGauges.get(name);
    if (gauge) {
      if (labels) {
        gauge.set(labels, value);
      } else {
        gauge.set(value);
      }
    } else {
      this.logger.warn(`Gauge ${name} not found`);
    }
  }

  observeHistogram(
    name: string,
    value: number,
    labels?: Record<string, string>,
  ): void {
    const histogram = this.customHistograms.get(name);
    if (histogram) {
      if (labels) {
        histogram.observe(labels, value);
      } else {
        histogram.observe(value);
      }
    } else {
      this.logger.warn(`Histogram ${name} not found`);
    }
  }

  startTimer(name: string, labels?: Record<string, string>): () => void {
    const histogram = this.customHistograms.get(name);
    if (histogram) {
      return histogram.startTimer(labels);
    } else {
      this.logger.warn(`Histogram ${name} not found for timer`);
      return () => {}; // No-op function
    }
  }

  // ===== MÉTRICAS ESPECÍFICAS DE LA APLICACIÓN =====

  recordHttpRequest(
    method: string,
    route: string,
    statusCode: number,
    duration: number,
  ): void {
    this.incrementCounter("http_requests_total", {
      method,
      route,
      status: statusCode.toString(),
    });
    this.observeHistogram("http_request_duration_seconds", duration / 1000, {
      method,
      route,
    });
  }

  recordDatabaseQuery(
    database: string,
    operation: string,
    duration: number,
  ): void {
    this.incrementCounter("database_queries_total", { database, operation });
    this.observeHistogram("database_query_duration_seconds", duration / 1000, {
      database,
      operation,
    });
  }

  recordCacheOperation(operation: string, result: string): void {
    this.incrementCounter("cache_operations_total", { operation, result });
  }

  updateCacheSize(type: string, size: number): void {
    this.setGauge("cache_size", size, { type });
  }

  recordCacheInvalidation(tag: string): void {
    this.incrementCounter("cache_invalidations_total", { tag });
  }

  updateCircuitBreakerState(
    name: string,
    state: "open" | "closed" | "half_open",
  ): void {
    const stateValue = state === "open" ? 1 : state === "half_open" ? 0.5 : 0;
    this.setGauge("circuit_breaker_state", stateValue, { name });
  }

  recordCircuitBreakerEvent(name: string, event: string): void {
    this.incrementCounter("circuit_breaker_events_total", { name, event });
  }

  recordRetryAttempt(operation: string, delay: number): void {
    this.incrementCounter("retry_attempts_total", { operation });
    this.observeHistogram("retry_delay_seconds", delay / 1000, { operation });
  }

  // ===== RECOPILACIÓN DE MÉTRICAS =====

  private async collectMetricsSnapshot(): Promise<void> {
    try {
      const snapshot: MetricsSnapshot = {
        timestamp: new Date(),
        httpRequests: await this.getHttpMetrics(),
        cache: await this.getCacheMetrics(),
        database: await this.getDatabaseMetrics(),
        circuitBreakers: await this.getCircuitBreakerMetrics(),
        system: this.getSystemMetrics(),
      };

      this.snapshots.push(snapshot);

      if (this.snapshots.length > this.maxSnapshots) {
        this.snapshots.shift();
      }

      this.logger.debug("Metrics snapshot collected", {
        timestamp: snapshot.timestamp,
        httpSuccessRate: snapshot.httpRequests.successRate,
        cacheHitRatio: snapshot.cache.hitRatio,
      });
    } catch (error) {
      this.logger.error("Error collecting metrics snapshot:", error);
    }
  }

  private async getHttpMetrics(): Promise<MetricsSnapshot["httpRequests"]> {
    try {
      const httpRequestsCounter = this.customCounters.get(
        "http_requests_total",
      );
      const httpDurationHistogram = this.customHistograms.get(
        "http_request_duration_seconds",
      );

      if (!httpRequestsCounter || !httpDurationHistogram) {
        return {
          total: 0,
          errors: 0,
          successRate: 100,
          averageResponseTime: 0,
          p95ResponseTime: 0,
        };
      }

      const metrics = await httpRequestsCounter.get();
      let total = 0;
      let errors = 0;

      metrics.values.forEach((value) => {
        total += value.value;
        const status = parseInt(<string>value?.labels?.status || "200");
        if (status >= 400) {
          errors += value.value;
        }
      });

      const successRate = total > 0 ? ((total - errors) / total) * 100 : 100;

      // Obtener percentiles del histograma
      const durationMetrics = await httpDurationHistogram.get();
      const buckets =
        durationMetrics.values[0]?.metricName ===
        "http_request_duration_seconds"
          ? (durationMetrics.values[0] as any)
          : null;

      return {
        total,
        errors,
        successRate: parseFloat(successRate.toFixed(2)),
        averageResponseTime:
          buckets?.sum && buckets?.count
            ? (buckets.sum / buckets.count) * 1000
            : 0,
        p95ResponseTime: 0, // Simplificado, requeriría cálculo más complejo
      };
    } catch (error) {
      this.logger.error("Error getting HTTP metrics:", error);
      return {
        total: 0,
        errors: 0,
        successRate: 100,
        averageResponseTime: 0,
        p95ResponseTime: 0,
      };
    }
  }

  private async getCacheMetrics(): Promise<MetricsSnapshot["cache"]> {
    try {
      const cacheOpsCounter = this.customCounters.get("cache_operations_total");
      const cacheSizeGauge = this.customGauges.get("cache_size");

      let operations = 0;
      let hits = 0;
      let errors = 0;
      let localCacheSize = 0;

      if (cacheOpsCounter) {
        const metrics = await cacheOpsCounter.get();
        metrics.values.forEach((value) => {
          operations += value.value;
          if (value.labels.result === "hit") {
            hits += value.value;
          } else if (value.labels.result === "error") {
            errors += value.value;
          }
        });
      }

      if (cacheSizeGauge) {
        const sizeMetrics = await cacheSizeGauge.get();
        const localCacheMetric = sizeMetrics.values.find(
          (v) => v.labels.type === "local",
        );
        localCacheSize = localCacheMetric?.value || 0;
      }

      const hitRatio = operations > 0 ? (hits / operations) * 100 : 0;

      return {
        hitRatio: parseFloat(hitRatio.toFixed(2)),
        localCacheSize,
        operations,
        errors,
      };
    } catch (error) {
      this.logger.error("Error getting cache metrics:", error);
      return {
        hitRatio: 0,
        localCacheSize: 0,
        operations: 0,
        errors: 0,
      };
    }
  }

  private async getDatabaseMetrics(): Promise<MetricsSnapshot["database"]> {
    try {
      const connectionsGauge = this.customGauges.get(
        "database_connections_active",
      );
      const queriesCounter = this.customCounters.get("database_queries_total");

      let connections = 0;
      let queriesPerSecond = 0;
      let averageQueryTime = 0;

      if (connectionsGauge) {
        const metrics = await connectionsGauge.get();
        connections =
          metrics?.values?.reduce((sum, value) => sum + value.value, 0) ?? 0;
      }

      if (queriesCounter) {
        const metrics = await queriesCounter.get();
        const totalQueries =
          metrics?.values?.reduce((sum, value) => sum + value.value, 0) ?? 0;

        // Aproximación simple para QPS (últimos 30 segundos)
        queriesPerSecond = totalQueries / 30;
      }

      return {
        connections,
        queriesPerSecond: parseFloat(queriesPerSecond.toFixed(2)),
        averageQueryTime,
      };
    } catch (error) {
      this.logger.error("Error getting database metrics:", error);
      return {
        connections: 0,
        queriesPerSecond: 0,
        averageQueryTime: 0,
      };
    }
  }

  private async getCircuitBreakerMetrics(): Promise<
    MetricsSnapshot["circuitBreakers"]
  > {
    try {
      const cbStateGauge = this.customGauges.get("circuit_breaker_state");

      let open = 0;
      let halfOpen = 0;
      let closed = 0;

      if (cbStateGauge) {
        const metrics = await cbStateGauge.get();
        metrics.values.forEach((value) => {
          if (value.value === 1) open++;
          else if (value.value === 0.5) halfOpen++;
          else if (value.value === 0) closed++;
        });
      }

      return { open, halfOpen, closed };
    } catch (error) {
      this.logger.error("Error getting circuit breaker metrics:", error);
      return { open: 0, halfOpen: 0, closed: 0 };
    }
  }

  private getSystemMetrics(): MetricsSnapshot["system"] {
    try {
      const memoryUsage = process.memoryUsage();
      const uptime = process.uptime();

      return {
        memoryUsage: memoryUsage.heapUsed,
        cpuUsage: 0, // Requeriría medición más compleja
        uptime,
      };
    } catch (error) {
      this.logger.error("Error getting system metrics:", error);
      return {
        memoryUsage: 0,
        cpuUsage: 0,
        uptime: 0,
      };
    }
  }

  private updateSystemMetrics(): void {
    try {
      const memoryUsage = process.memoryUsage();

      this.setGauge("nodejs_memory_usage_bytes", memoryUsage.heapUsed, {
        type: "heap_used",
      });
      this.setGauge("nodejs_memory_usage_bytes", memoryUsage.heapTotal, {
        type: "heap_total",
      });
      this.setGauge("nodejs_memory_usage_bytes", memoryUsage.rss, {
        type: "rss",
      });
      this.setGauge("nodejs_memory_usage_bytes", memoryUsage.external, {
        type: "external",
      });

      // Handle count aproximado
      this.setGauge(
        "nodejs_active_handles",
        (process as any)._getActiveHandles?.()?.length || 0,
      );
      this.setGauge(
        "nodejs_active_requests",
        (process as any)._getActiveRequests?.()?.length || 0,
      );
    } catch (error) {
      this.logger.error("Error updating system metrics:", error);
    }
  }

  private cleanupOldSnapshots(): void {
    const cutoffTime = Date.now() - 24 * 60 * 60 * 1000; // 24 horas
    const initialLength = this.snapshots.length;

    // Mantener solo snapshots de las últimas 24 horas
    while (
      this.snapshots.length > 0 &&
      this.snapshots[0].timestamp.getTime() < cutoffTime
    ) {
      this.snapshots.shift();
    }

    const removed = initialLength - this.snapshots.length;
    if (removed > 0) {
      this.logger.debug(`Cleaned up ${removed} old metric snapshots`);
    }
  }

  // ===== MÉTODOS PÚBLICOS PARA CONSULTAR MÉTRICAS =====

  getCurrentMetrics(): MetricsSnapshot | null {
    return this.snapshots.length > 0
      ? this.snapshots[this.snapshots.length - 1]
      : null;
  }

  getMetricsHistory(hours = 24): MetricsSnapshot[] {
    const cutoffTime = Date.now() - hours * 60 * 60 * 1000;
    return this.snapshots.filter(
      (snapshot) => snapshot.timestamp.getTime() >= cutoffTime,
    );
  }

  getMetricsTrends(hours = 1): any {
    const recentSnapshots = this.getMetricsHistory(hours);

    if (recentSnapshots.length < 2) {
      return { message: "Insufficient data for trends" };
    }

    const first = recentSnapshots[0];
    const last = recentSnapshots[recentSnapshots.length - 1];

    return {
      timeRange: `${hours} hours`,
      httpRequests: {
        totalChange: last.httpRequests.total - first.httpRequests.total,
        successRateChange:
          last.httpRequests.successRate - first.httpRequests.successRate,
        avgResponseTimeChange:
          last.httpRequests.averageResponseTime -
          first.httpRequests.averageResponseTime,
      },
      cache: {
        hitRatioChange: last.cache.hitRatio - first.cache.hitRatio,
        operationsChange: last.cache.operations - first.cache.operations,
      },
      system: {
        memoryChange: last.system.memoryUsage - first.system.memoryUsage,
      },
    };
  }

  async exportPrometheusMetrics(): Promise<string> {
    return await register.metrics();
  }

  getHealthSummary(): {
    status: "healthy" | "degraded" | "unhealthy";
    checks: Record<string, boolean>;
    summary: string;
  } {
    const current = this.getCurrentMetrics();

    if (!current) {
      return {
        status: "unhealthy",
        checks: {},
        summary: "No metrics available",
      };
    }

    const checks = {
      httpSuccessRate: current.httpRequests.successRate >= 95,
      cacheHitRatio: current.cache.hitRatio >= 70,
      circuitBreakersHealthy: current.circuitBreakers.open === 0,
      memoryUsage: current.system.memoryUsage < 1024 * 1024 * 1024, // < 1GB
      responseTime: current.httpRequests.averageResponseTime < 1000, // < 1s
    };

    const healthyChecks = Object.values(checks).filter(Boolean).length;
    const totalChecks = Object.keys(checks).length;

    let status: "healthy" | "degraded" | "unhealthy";
    if (healthyChecks === totalChecks) {
      status = "healthy";
    } else if (healthyChecks >= totalChecks * 0.7) {
      status = "degraded";
    } else {
      status = "unhealthy";
    }

    return {
      status,
      checks,
      summary: `${healthyChecks}/${totalChecks} health checks passing`,
    };
  }

  reset(): void {
    this.snapshots.length = 0;
    register.clear();
    this.customCounters.clear();
    this.customGauges.clear();
    this.customHistograms.clear();
    this.setupDefaultMetrics();
    this.logger.log("Metrics service reset");
  }
}
