import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { initTracer, JaegerTracer } from 'jaeger-client';
import { Tracer, Span, SpanContext, FORMAT_HTTP_HEADERS, SpanOptions as OpenTracingSpanOptions } from 'opentracing';

export interface SpanOptions {
  operationName: string;
  childOf?: Span | SpanContext;
  tags?: { [key: string]: any };
  startTime?: number;
}

export interface TraceContext {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
}

@Injectable()
export class TracingService {
  private readonly logger = new Logger(TracingService.name);
  private tracer: Tracer;

  constructor(private readonly configService: ConfigService) {
    this.initializeTracer();
  }

  private initializeTracer(): void {
    try {
      const serviceName = 'ecommerce-middleware';
      const jaegerEndpoint = this.configService.get<string>(
        'JAEGER_ENDPOINT',
        'http://localhost:14268/api/traces' // Default to localhost for development
      );

      // Check if we're running in Docker by looking at the endpoint
      const isDockerized = jaegerEndpoint.includes('jaeger:');

      const config = {
        serviceName,
        sampler: {
          type: 'const',
          param: 1, // Sample all traces in development
        },
        reporter: {
          logSpans: false, // Reduce log noise
          agentHost: this.extractHost(jaegerEndpoint),
          agentPort: this.extractPort(jaegerEndpoint),
          collectorEndpoint: jaegerEndpoint,
          // Add timeout configuration to prevent hanging
          flushIntervalMs: 2000,
        },
      };

      this.tracer = initTracer(config, {
        logger: {
          info: (msg: string) => {
            // Only log important messages to reduce noise
            if (msg.includes('error') || msg.includes('failed')) {
              this.logger.warn(`Jaeger: ${msg}`);
            }
          },
          error: (msg: string) => {
            // Make Jaeger errors less noisy
            if (msg.includes('ENOTFOUND') || msg.includes('getaddrinfo')) {
              this.logger.debug(`Jaeger connection issue (using no-op): ${msg}`);
            } else {
              this.logger.error(`Jaeger: ${msg}`);
            }
          },
        },
      });

      this.logger.log(`Tracing initialized for service: ${serviceName} (endpoint: ${jaegerEndpoint})`);

      // Test connection with a timeout
      if (!isDockerized) {
        this.logger.warn('Jaeger endpoint points to external service - some traces may fail silently');
      }
    } catch (error) {
      this.logger.warn('Jaeger not available - using no-op tracer for development');
      // Create a no-op tracer as fallback
      this.tracer = new NoOpTracer() as any;
    }
  }

  private extractHost(endpoint: string): string {
    try {
      const url = new URL(endpoint);
      return url.hostname;
    } catch {
      return 'jaeger';
    }
  }

  private extractPort(endpoint: string): number {
    try {
      const url = new URL(endpoint);
      return parseInt(url.port) || 14268;
    } catch {
      return 14268;
    }
  }

  /**
   * Get the global tracer instance
   */
  getTracer(): Tracer {
    return this.tracer;
  }

  /**
   * Start a new span
   */
  startSpan(options: SpanOptions): Span {
    const span = this.tracer.startSpan(options.operationName, {
      childOf: options.childOf,
      tags: options.tags,
      startTime: options.startTime,
    });

    // Add default tags
    span.setTag('service.name', 'ecommerce-middleware');
    span.setTag('service.version', '1.0.0');

    if (options.tags) {
      Object.entries(options.tags).forEach(([key, value]) => {
        span.setTag(key, value);
      });
    }

    return span;
  }

  /**
   * Start a child span
   */
  startChildSpan(parentSpan: Span, operationName: string, tags?: { [key: string]: any }): Span {
    return this.startSpan({
      operationName,
      childOf: parentSpan,
      tags,
    });
  }

  /**
   * Trace a function execution
   */
  async trace<T>(
    operationName: string,
    fn: (span: Span) => Promise<T>,
    parentSpan?: Span,
    tags?: { [key: string]: any }
  ): Promise<T> {
    const span = this.startSpan({
      operationName,
      childOf: parentSpan,
      tags,
    });

    try {
      const startTime = Date.now();
      const result = await fn(span);

      const duration = Date.now() - startTime;
      span.setTag('duration_ms', duration);
      span.setTag('success', true);

      span.finish();
      return result;
    } catch (error) {
      span.setTag('error', true);
      span.setTag('error.message', error.message);
      span.setTag('error.stack', error.stack);
      span.log({
        event: 'error',
        message: error.message,
        stack: error.stack,
      });

      span.finish();
      throw error;
    }
  }

  /**
   * Trace HTTP request
   */
  traceHttpRequest(
    operationName: string,
    method: string,
    url: string,
    parentSpan?: Span
  ): Span {
    const span = this.startSpan({
      operationName,
      childOf: parentSpan,
      tags: {
        'span.kind': 'client',
        'http.method': method,
        'http.url': url,
        'component': 'http',
      },
    });

    return span;
  }

  /**
   * Trace database operation
   */
  traceDatabaseOperation(
    operationName: string,
    dbType: string,
    query: string,
    parentSpan?: Span
  ): Span {
    const span = this.startSpan({
      operationName,
      childOf: parentSpan,
      tags: {
        'span.kind': 'client',
        'db.type': dbType,
        'db.statement': query,
        'component': 'database',
      },
    });

    return span;
  }

  /**
   * Trace cache operation
   */
  traceCacheOperation(
    operation: string,
    cacheType: string,
    key: string,
    parentSpan?: Span
  ): Span {
    const span = this.startSpan({
      operationName: `cache.${operation}`,
      childOf: parentSpan,
      tags: {
        'span.kind': 'client',
        'cache.type': cacheType,
        'cache.key': key,
        'cache.operation': operation,
        'component': 'cache',
      },
    });

    return span;
  }

  /**
   * Trace workflow execution
   */
  traceWorkflow(
    workflowType: string,
    workflowId: string,
    parentSpan?: Span
  ): Span {
    const span = this.startSpan({
      operationName: `workflow.${workflowType}`,
      childOf: parentSpan,
      tags: {
        'workflow.type': workflowType,
        'workflow.id': workflowId,
        'component': 'temporal',
      },
    });

    return span;
  }

  /**
   * Trace activity execution
   */
  traceActivity(
    activityType: string,
    activityId: string,
    parentSpan?: Span
  ): Span {
    const span = this.startSpan({
      operationName: `activity.${activityType}`,
      childOf: parentSpan,
      tags: {
        'activity.type': activityType,
        'activity.id': activityId,
        'component': 'temporal',
      },
    });

    return span;
  }

  /**
   * Extract trace context from HTTP headers
   */
  extractFromHeaders(headers: { [key: string]: string }): SpanContext | null {
    try {
      return this.tracer.extract(FORMAT_HTTP_HEADERS, headers);
    } catch (error) {
      this.logger.warn('Failed to extract trace context from headers:', error.message);
      return null;
    }
  }

  /**
   * Inject trace context into HTTP headers
   */
  injectToHeaders(span: Span, headers: { [key: string]: string }): void {
    try {
      this.tracer.inject(span.context(), FORMAT_HTTP_HEADERS, headers);
    } catch (error) {
      this.logger.warn('Failed to inject trace context to headers:', error.message);
    }
  }

  /**
   * Get trace context from span
   */
  getTraceContext(span: Span): TraceContext {
    const context = span.context() as any;
    return {
      traceId: context.traceId || 'unknown',
      spanId: context.spanId || 'unknown',
      parentSpanId: context.parentId,
    };
  }

  /**
   * Add tags to span
   */
  addTags(span: Span, tags: { [key: string]: any }): void {
    Object.entries(tags).forEach(([key, value]) => {
      span.setTag(key, value);
    });
  }

  /**
   * Log to span
   */
  logToSpan(span: Span, event: string, data?: { [key: string]: any }): void {
    span.log({
      event,
      timestamp: Date.now(),
      ...data,
    });
  }

  /**
   * Create decorator for tracing methods
   */
  traceMethod(operationName?: string) {
    return (target: any, propertyKey: string, descriptor: PropertyDescriptor) => {
      const originalMethod = descriptor.value;
      const operation = operationName || `${target.constructor.name}.${propertyKey}`;

      descriptor.value = async function (...args: any[]) {
        const span = this.tracingService?.startSpan({
          operationName: operation,
          tags: {
            'method.class': target.constructor.name,
            'method.name': propertyKey,
          },
        });

        try {
          const result = await originalMethod.apply(this, args);
          span?.setTag('success', true);
          return result;
        } catch (error) {
          span?.setTag('error', true);
          span?.setTag('error.message', error.message);
          throw error;
        } finally {
          span?.finish();
        }
      };

      return descriptor;
    };
  }

  /**
   * Create middleware for Express to trace HTTP requests
   */
  createHttpMiddleware() {
    return (req: any, res: any, next: any) => {
      const operationName = `HTTP ${req.method} ${req.route?.path || req.path}`;
      const parentContext = this.extractFromHeaders(req.headers);

      const span = this.startSpan({
        operationName,
        childOf: parentContext,
        tags: {
          'span.kind': 'server',
          'http.method': req.method,
          'http.url': req.originalUrl,
          'http.user_agent': req.get('User-Agent'),
          'http.remote_addr': req.ip,
          'component': 'http',
        },
      });

      // Add span to request object
      req.span = span;
      req.traceContext = this.getTraceContext(span);

      // Override res.end to finish span
      const originalEnd = res.end;
      res.end = function (...args: any[]) {
        span.setTag('http.status_code', res.statusCode);
        span.setTag('success', res.statusCode < 400);

        if (res.statusCode >= 400) {
          span.setTag('error', true);
        }

        span.finish();
        originalEnd.apply(res, args);
      };

      next();
    };
  }

  /**
   * Close tracer (cleanup)
   */
  close(): void {
    if (this.tracer && typeof (this.tracer as any).close === 'function') {
      (this.tracer as any).close();
      this.logger.log('Tracer closed');
    }
  }
}

/**
 * No-op tracer for fallback
 */
class NoOpTracer {
  startSpan(name: string, options?: OpenTracingSpanOptions): Span {
    return new NoOpSpan() as any;
  }

  _startSpan(name: string, options?: OpenTracingSpanOptions): Span {
    return new NoOpSpan() as any;
  }

  extract(format: string, carrier: any): SpanContext | null {
    return null;
  }

  _extract(format: string, carrier: any): SpanContext | null {
    return null;
  }

  inject(spanContext: SpanContext | Span, format: string, carrier: any): void {
    // No-op
  }

  _inject(spanContext: SpanContext | Span, format: string, carrier: any): void {
    // No-op
  }
}

/**
 * No-op span for fallback
 */
class NoOpSpan {
  tracer(): Tracer {
    return new NoOpTracer() as any;
  }

  setOperationName(name: string): this {
    return this;
  }

  setBaggageItem(key: string, value: string): this {
    return this;
  }

  getBaggageItem(key: string): string | undefined {
    return undefined;
  }

  setTag(key: string, value: any): this {
    return this;
  }

  addTags(keyValueMap: { [key: string]: any }): this {
    return this;
  }

  log(keyValuePairs: { [key: string]: any }, timestamp?: number): this {
    return this;
  }

  logEvent(eventName: string, payload?: any): void {
    // No-op
  }

  finish(finishTime?: number): void {
    // No-op
  }

  context(): SpanContext {
    return {} as SpanContext;
  }
}