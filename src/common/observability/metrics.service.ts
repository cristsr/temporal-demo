import { Injectable, Logger } from '@nestjs/common';
import {
  register,
  Counter,
  Histogram,
  Gauge,
  Summary,
  collectDefaultMetrics,
} from 'prom-client';

@Injectable()
export class MetricsService {
  private readonly logger = new Logger(MetricsService.name);

  // HTTP Metrics
  public readonly httpRequestsTotal = new Counter({
    name: 'ecommerce_http_requests_total',
    help: 'Total number of HTTP requests',
    labelNames: ['method', 'route', 'status_code'],
  });

  public readonly httpRequestDuration = new Histogram({
    name: 'ecommerce_http_request_duration_seconds',
    help: 'HTTP request duration in seconds',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  });

  // Cache Metrics
  public readonly cacheOperationsTotal = new Counter({
    name: 'ecommerce_cache_operations_total',
    help: 'Total number of cache operations',
    labelNames: ['operation', 'level', 'domain', 'result'],
  });

  public readonly cacheHitRatio = new Gauge({
    name: 'ecommerce_cache_hit_ratio',
    help: 'Cache hit ratio by level and domain',
    labelNames: ['level', 'domain'],
  });

  public readonly cacheSizeBytes = new Gauge({
    name: 'ecommerce_cache_size_bytes',
    help: 'Cache size in bytes',
    labelNames: ['level', 'cache_name'],
  });

  public readonly cacheEvictions = new Counter({
    name: 'ecommerce_cache_evictions_total',
    help: 'Total number of cache evictions',
    labelNames: ['level', 'domain', 'reason'],
  });

  // Circuit Breaker Metrics
  public readonly circuitBreakerState = new Gauge({
    name: 'ecommerce_circuit_breaker_state',
    help: 'Circuit breaker state (0=closed, 1=open, 2=half_open)',
    labelNames: ['breaker_name'],
  });

  public readonly circuitBreakerFailures = new Counter({
    name: 'ecommerce_circuit_breaker_failures_total',
    help: 'Total circuit breaker failures',
    labelNames: ['breaker_name'],
  });

  public readonly circuitBreakerSuccesses = new Counter({
    name: 'ecommerce_circuit_breaker_successes_total',
    help: 'Total circuit breaker successes',
    labelNames: ['breaker_name'],
  });

  // Rate Limiter Metrics
  public readonly rateLimitRequests = new Counter({
    name: 'ecommerce_rate_limit_requests_total',
    help: 'Total rate limit requests',
    labelNames: ['limiter_name', 'result'],
  });

  public readonly rateLimitBlocked = new Counter({
    name: 'ecommerce_rate_limit_blocked_total',
    help: 'Total blocked requests due to rate limiting',
    labelNames: ['limiter_name'],
  });

  // Bulkhead Metrics
  public readonly bulkheadActiveRequests = new Gauge({
    name: 'ecommerce_bulkhead_active_requests',
    help: 'Current active requests in bulkhead',
    labelNames: ['bulkhead_name'],
  });

  public readonly bulkheadQueuedRequests = new Gauge({
    name: 'ecommerce_bulkhead_queued_requests',
    help: 'Current queued requests in bulkhead',
    labelNames: ['bulkhead_name'],
  });

  public readonly bulkheadRejectedRequests = new Counter({
    name: 'ecommerce_bulkhead_rejected_total',
    help: 'Total rejected requests by bulkhead',
    labelNames: ['bulkhead_name', 'reason'],
  });

  // Temporal Workflow Metrics
  public readonly workflowsStarted = new Counter({
    name: 'ecommerce_workflows_started_total',
    help: 'Total workflows started',
    labelNames: ['workflow_type'],
  });

  public readonly workflowsCompleted = new Counter({
    name: 'ecommerce_workflows_completed_total',
    help: 'Total workflows completed',
    labelNames: ['workflow_type', 'status'],
  });

  public readonly workflowDuration = new Histogram({
    name: 'ecommerce_workflow_duration_seconds',
    help: 'Workflow execution duration in seconds',
    labelNames: ['workflow_type', 'status'],
    buckets: [1, 5, 10, 30, 60, 120, 300, 600, 1800, 3600],
  });

  public readonly activitiesExecuted = new Counter({
    name: 'ecommerce_activities_executed_total',
    help: 'Total activities executed',
    labelNames: ['activity_type', 'status'],
  });

  public readonly activityDuration = new Histogram({
    name: 'ecommerce_activity_duration_seconds',
    help: 'Activity execution duration in seconds',
    labelNames: ['activity_type', 'status'],
    buckets: [0.1, 0.5, 1, 2, 5, 10, 30, 60],
  });

  // Business Metrics
  public readonly ordersTotal = new Counter({
    name: 'ecommerce_orders_total',
    help: 'Total number of orders',
    labelNames: ['status'],
  });

  public readonly orderValue = new Histogram({
    name: 'ecommerce_order_value_usd',
    help: 'Order value in USD',
    labelNames: ['currency'],
    buckets: [10, 25, 50, 100, 250, 500, 1000, 2500, 5000],
  });

  public readonly paymentsTotal = new Counter({
    name: 'ecommerce_payments_total',
    help: 'Total number of payments',
    labelNames: ['status', 'payment_method'],
  });

  public readonly paymentAmount = new Histogram({
    name: 'ecommerce_payment_amount_usd',
    help: 'Payment amount in USD',
    labelNames: ['payment_method', 'status'],
    buckets: [10, 25, 50, 100, 250, 500, 1000, 2500, 5000],
  });

  public readonly inventoryReservations = new Gauge({
    name: 'ecommerce_inventory_reservations',
    help: 'Current inventory reservations',
    labelNames: ['product_id'],
  });

  public readonly shipmentsTotal = new Counter({
    name: 'ecommerce_shipments_total',
    help: 'Total number of shipments',
    labelNames: ['carrier', 'shipping_method', 'status'],
  });

  // Database Metrics
  public readonly databaseConnections = new Gauge({
    name: 'ecommerce_database_connections',
    help: 'Current database connections',
    labelNames: ['database', 'state'],
  });

  public readonly databaseQueries = new Counter({
    name: 'ecommerce_database_queries_total',
    help: 'Total database queries',
    labelNames: ['operation', 'table'],
  });

  public readonly databaseQueryDuration = new Histogram({
    name: 'ecommerce_database_query_duration_seconds',
    help: 'Database query duration in seconds',
    labelNames: ['operation', 'table'],
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1],
  });

  // Redis Metrics
  public readonly redisConnections = new Gauge({
    name: 'ecommerce_redis_connections',
    help: 'Current Redis connections',
    labelNames: ['cluster_node'],
  });

  public readonly redisOperations = new Counter({
    name: 'ecommerce_redis_operations_total',
    help: 'Total Redis operations',
    labelNames: ['operation', 'cluster_node'],
  });

  public readonly redisOperationDuration = new Histogram({
    name: 'ecommerce_redis_operation_duration_seconds',
    help: 'Redis operation duration in seconds',
    labelNames: ['operation', 'cluster_node'],
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5],
  });

  constructor() {
    // Collect default Node.js metrics
    collectDefaultMetrics({ register });

    this.logger.log('Metrics service initialized with Prometheus');
  }

  /**
   * Record HTTP request metrics
   */
  recordHttpRequest(
    method: string,
    route: string,
    statusCode: number,
    duration: number,
  ): void {
    this.httpRequestsTotal.inc({ method, route, status_code: statusCode });
    this.httpRequestDuration.observe(
      { method, route, status_code: statusCode },
      duration / 1000, // Convert to seconds
    );
  }

  /**
   * Record cache operation metrics
   */
  recordCacheOperation(
    operation: 'get' | 'set' | 'del' | 'invalidate',
    level: 'l1' | 'l2',
    domain: string,
    result: 'hit' | 'miss' | 'success' | 'error',
  ): void {
    this.cacheOperationsTotal.inc({ operation, level, domain, result });
  }

  /**
   * Update cache hit ratio
   */
  updateCacheHitRatio(level: 'l1' | 'l2', domain: string, ratio: number): void {
    this.cacheHitRatio.set({ level, domain }, ratio);
  }

  /**
   * Record cache eviction
   */
  recordCacheEviction(
    level: 'l1' | 'l2',
    domain: string,
    reason: 'size' | 'ttl' | 'manual',
  ): void {
    this.cacheEvictions.inc({ level, domain, reason });
  }

  /**
   * Update circuit breaker state
   */
  updateCircuitBreakerState(
    breakerName: string,
    state: 'closed' | 'open' | 'half_open',
  ): void {
    const stateValue = state === 'closed' ? 0 : state === 'open' ? 1 : 2;
    this.circuitBreakerState.set({ breaker_name: breakerName }, stateValue);
  }

  /**
   * Record circuit breaker result
   */
  recordCircuitBreakerResult(
    breakerName: string,
    success: boolean,
  ): void {
    if (success) {
      this.circuitBreakerSuccesses.inc({ breaker_name: breakerName });
    } else {
      this.circuitBreakerFailures.inc({ breaker_name: breakerName });
    }
  }

  /**
   * Record rate limit result
   */
  recordRateLimitResult(
    limiterName: string,
    allowed: boolean,
  ): void {
    const result = allowed ? 'allowed' : 'blocked';
    this.rateLimitRequests.inc({ limiter_name: limiterName, result });

    if (!allowed) {
      this.rateLimitBlocked.inc({ limiter_name: limiterName });
    }
  }

  /**
   * Update bulkhead metrics
   */
  updateBulkheadMetrics(
    bulkheadName: string,
    activeRequests: number,
    queuedRequests: number,
  ): void {
    this.bulkheadActiveRequests.set({ bulkhead_name: bulkheadName }, activeRequests);
    this.bulkheadQueuedRequests.set({ bulkhead_name: bulkheadName }, queuedRequests);
  }

  /**
   * Record bulkhead rejection
   */
  recordBulkheadRejection(
    bulkheadName: string,
    reason: 'capacity' | 'queue_full' | 'timeout',
  ): void {
    this.bulkheadRejectedRequests.inc({ bulkhead_name: bulkheadName, reason });
  }

  /**
   * Record workflow start
   */
  recordWorkflowStart(workflowType: string): void {
    this.workflowsStarted.inc({ workflow_type: workflowType });
  }

  /**
   * Record workflow completion
   */
  recordWorkflowCompletion(
    workflowType: string,
    status: 'completed' | 'failed' | 'cancelled',
    duration: number,
  ): void {
    this.workflowsCompleted.inc({ workflow_type: workflowType, status });
    this.workflowDuration.observe(
      { workflow_type: workflowType, status },
      duration / 1000, // Convert to seconds
    );
  }

  /**
   * Record activity execution
   */
  recordActivityExecution(
    activityType: string,
    status: 'success' | 'failure',
    duration: number,
  ): void {
    this.activitiesExecuted.inc({ activity_type: activityType, status });
    this.activityDuration.observe(
      { activity_type: activityType, status },
      duration / 1000, // Convert to seconds
    );
  }

  /**
   * Record order creation
   */
  recordOrder(status: string, value: number, currency: string = 'USD'): void {
    this.ordersTotal.inc({ status });
    this.orderValue.observe({ currency }, value);
  }

  /**
   * Record payment
   */
  recordPayment(
    status: 'success' | 'failed' | 'pending',
    paymentMethod: string,
    amount: number,
  ): void {
    this.paymentsTotal.inc({ status, payment_method: paymentMethod });
    this.paymentAmount.observe({ payment_method: paymentMethod, status }, amount);
  }

  /**
   * Update inventory reservation
   */
  updateInventoryReservation(productId: string, reservations: number): void {
    this.inventoryReservations.set({ product_id: productId }, reservations);
  }

  /**
   * Record shipment
   */
  recordShipment(
    carrier: string,
    shippingMethod: string,
    status: string,
  ): void {
    this.shipmentsTotal.inc({ carrier, shipping_method: shippingMethod, status });
  }

  /**
   * Record database query
   */
  recordDatabaseQuery(
    operation: 'select' | 'insert' | 'update' | 'delete',
    table: string,
    duration: number,
  ): void {
    this.databaseQueries.inc({ operation, table });
    this.databaseQueryDuration.observe(
      { operation, table },
      duration / 1000, // Convert to seconds
    );
  }

  /**
   * Record Redis operation
   */
  recordRedisOperation(
    operation: string,
    clusterNode: string,
    duration: number,
  ): void {
    this.redisOperations.inc({ operation, cluster_node: clusterNode });
    this.redisOperationDuration.observe(
      { operation, cluster_node: clusterNode },
      duration / 1000, // Convert to seconds
    );
  }

  /**
   * Get all metrics
   */
  async getMetrics(): Promise<string> {
    return register.metrics();
  }

  /**
   * Get metrics by name
   */
  getMetricByName(name: string) {
    return register.getSingleMetric(name);
  }

  /**
   * Clear all metrics
   */
  clearMetrics(): void {
    register.clear();
  }

  /**
   * Get metrics summary for health checks
   */
  getMetricsSummary() {
    return {
      httpRequests: this.httpRequestsTotal.get(),
      cacheOperations: this.cacheOperationsTotal.get(),
      workflows: this.workflowsStarted.get(),
      orders: this.ordersTotal.get(),
      payments: this.paymentsTotal.get(),
    };
  }
}