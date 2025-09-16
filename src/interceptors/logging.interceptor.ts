import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from "@nestjs/common";
import { Observable } from "rxjs";
import { tap, catchError } from "rxjs/operators";
import { v4 as uuidv4 } from "uuid";

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger("HTTP");

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const startTime = Date.now();

    // Generar correlation ID si no existe
    const correlationId = request.headers["x-correlation-id"] || uuidv4();
    request.correlationId = correlationId;
    response.setHeader("x-correlation-id", correlationId);

    const { method, url, ip } = request;
    const userAgent = request.get("User-Agent") || "";

    this.logger.log(`➡️  ${method} ${url}`, {
      correlationId,
      method,
      url,
      ip,
      userAgent: userAgent.substring(0, 100), // Truncar user agent
      timestamp: new Date().toISOString(),
    });

    return next.handle().pipe(
      tap((data) => {
        const { statusCode } = response;
        const contentLength = response.get("content-length") || 0;
        const duration = Date.now() - startTime;

        this.logger.log(
          `⬅️  ${method} ${url} ${statusCode} ${contentLength} - ${duration}ms`,
          {
            correlationId,
            method,
            url,
            statusCode,
            contentLength,
            duration,
            ip,
            responseSize:
              typeof data === "object" ? JSON.stringify(data).length : 0,
          },
        );
      }),
      catchError((error) => {
        const duration = Date.now() - startTime;
        const statusCode = error.status || 500;

        this.logger.error(`❌ ${method} ${url} ${statusCode} - ${duration}ms`, {
          correlationId,
          method,
          url,
          statusCode,
          duration,
          ip,
          error: error.message,
          stack: error.stack?.split("\n").slice(0, 3).join("\n"), // Primeras 3 líneas del stack
        });

        throw error;
      }),
    );
  }
}
