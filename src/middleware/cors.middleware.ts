import { Injectable, NestMiddleware } from "@nestjs/common";
import { Request, Response, NextFunction } from "express";

@Injectable()
export class CorsMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const origin = req.headers.origin;

    // Lista de orígenes permitidos
    const allowedOrigins = [
      "http://localhost:3000",
      "http://localhost:3001",
      "http://localhost:3002",
      "http://localhost:8080", // Temporal UI
      "http://localhost:9090", // Prometheus
      process.env.FRONTEND_URL,
    ].filter(Boolean);

    // Verificar origen
    if (!origin || allowedOrigins.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin || "*");
    }

    // Headers permitidos
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Origin, X-Requested-With, Content-Type, Accept, Authorization, x-correlation-id, x-request-id",
    );

    // Métodos permitidos
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET, POST, PUT, DELETE, OPTIONS, PATCH",
    );

    // Permitir credentials
    res.setHeader("Access-Control-Allow-Credentials", "true");

    // Exponer headers personalizados
    res.setHeader(
      "Access-Control-Expose-Headers",
      "x-correlation-id, x-request-id, x-total-count, x-cache-status",
    );

    // Manejar preflight requests
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Max-Age", "86400"); // 24 horas
      res.status(200).end();
      return;
    }

    next();
  }
}
