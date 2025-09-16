import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from "@nestjs/common";
import { Observable } from "rxjs";
import { tap, catchError } from "rxjs/operators";
import { MetricsService } from "../services/metrics.service";

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  private readonly logger = new Logger(MetricsInterceptor.name);

  constructor(private readonly metricsService: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const startTime = Date.now();

    const method = request.method;
    const route = request.route?.path || request.url;

    return next.handle().pipe(
      tap(() => {
        const duration = Date.now() - startTime;
        const statusCode = response.statusCode;

        // Registrar métricas HTTP
        this.metricsService.recordHttpRequest(
          method,
          route,
          statusCode,
          duration,
        );

        // Log requests lentas
        if (duration > 5000) {
          this.logger.warn(
            `Slow request detected: ${method} ${route} took ${duration}ms`,
          );
        }
      }),
      catchError((error) => {
        const duration = Date.now() - startTime;
        const statusCode = error.status || 500;

        // Registrar métricas de error
        this.metricsService.recordHttpRequest(
          method,
          route,
          statusCode,
          duration,
        );

        this.logger.error(
          `Request failed: ${method} ${route} in ${duration}ms`,
          {
            error: error.message,
            statusCode,
          },
        );

        throw error;
      }),
    );
  }
}
