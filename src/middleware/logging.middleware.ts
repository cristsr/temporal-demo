import { Injectable, NestMiddleware, Logger } from "@nestjs/common";
import { Request, Response, NextFunction } from "express";
import { v4 as uuidv4 } from "uuid";

@Injectable()
export class LoggingMiddleware implements NestMiddleware {
  private readonly logger = new Logger("Middleware");

  use(req: Request, res: Response, next: NextFunction) {
    const startTime = Date.now();

    // Asignar correlation ID
    const correlationId =
      (req.headers["x-correlation-id"] as string) || uuidv4();
    req["correlationId"] = correlationId;
    res.setHeader("x-correlation-id", correlationId);

    // Asignar request ID único
    const requestId = uuidv4();
    req["requestId"] = requestId;
    res.setHeader("x-request-id", requestId);

    // Log de request inicial
    this.logger.debug(`🔍 Request started: ${req.method} ${req.originalUrl}`, {
      correlationId,
      requestId,
      method: req.method,
      url: req.originalUrl,
      ip: req.ip,
      userAgent: req.get("User-Agent")?.substring(0, 100),
      contentType: req.get("Content-Type"),
      contentLength: req.get("Content-Length"),
    });

    // Interceptar el final de la response
    res.on("finish", () => {
      const duration = Date.now() - startTime;
      const { statusCode } = res;
      const contentLength = res.get("content-length") || "0";

      const logLevel =
        statusCode >= 500 ? "error" : statusCode >= 400 ? "warn" : "log";
      const emoji = statusCode >= 500 ? "💥" : statusCode >= 400 ? "⚠️" : "✅";

      this.logger[logLevel](
        `${emoji} Request completed: ${req.method} ${req.originalUrl} ${statusCode} - ${duration}ms`,
        {
          correlationId,
          requestId,
          method: req.method,
          url: req.originalUrl,
          statusCode,
          duration,
          contentLength,
          ip: req.ip,
        },
      );
    });

    // Interceptar errores de conexión
    res.on("close", () => {
      if (!res.writableEnded) {
        const duration = Date.now() - startTime;
        this.logger.warn(
          `🔌 Connection closed prematurely: ${req.method} ${req.originalUrl} - ${duration}ms`,
          {
            correlationId,
            requestId,
            method: req.method,
            url: req.originalUrl,
            duration,
            ip: req.ip,
          },
        );
      }
    });

    next();
  }
}
