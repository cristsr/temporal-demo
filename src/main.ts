import { NestFactory } from "@nestjs/core";
import { ValidationPipe, Logger } from "@nestjs/common";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { ConfigService } from "@nestjs/config";
import { WinstonModule } from "nest-winston";
import * as winston from "winston";
import * as compression from "compression";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import { AppModule } from "./app.module";

async function bootstrap() {
  // Winston logger configuration
  const logger = WinstonModule.createLogger({
    transports: [
      new winston.transports.Console({
        format: winston.format.combine(
          winston.format.timestamp(),
          winston.format.colorize(),
          winston.format.printf(
            ({ timestamp, level, message, context, stack }) => {
              return `${timestamp} [${context || "App"}] ${level}: ${message}${
                stack ? `\n${stack}` : ""
              }`;
            }
          )
        ),
      }),
      new winston.transports.File({
        filename: "logs/error.log",
        level: "error",
        format: winston.format.combine(
          winston.format.timestamp(),
          winston.format.json()
        ),
      }),
      new winston.transports.File({
        filename: "logs/combined.log",
        format: winston.format.combine(
          winston.format.timestamp(),
          winston.format.json()
        ),
      }),
    ],
  });

  const app = await NestFactory.create(AppModule, {
    logger,
    cors: true,
  });

  const configService = app.get(ConfigService);
  const globalPrefix = "api";
  const port = configService.get("PORT") || 3000;

  // Security middleware
  app.use(helmet());
  app.use(compression());

  // Rate limiting
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      max: 1000, // limit each IP to 1000 requests per windowMs
      message: "Too many requests from this IP, please try again later.",
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      disableErrorMessages: process.env.NODE_ENV === "production",
    })
  );

  // Global prefix
  app.setGlobalPrefix(globalPrefix);

  // Swagger documentation
  if (process.env.NODE_ENV !== "production") {
    const config = new DocumentBuilder()
      .setTitle("Resilience Lab API")
      .setDescription("Advanced resilience patterns laboratory API")
      .setVersion("2.0.0")
      .addTag("orders", "Order management operations")
      .addTag("products", "Product catalog operations")
      .addTag("system", "System monitoring and health")
      .addTag("chaos", "Chaos engineering endpoints")
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup("api/docs", app, document, {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  // Graceful shutdown
  process.on("SIGTERM", async () => {
    logger.log("SIGTERM signal received: closing HTTP server");
    await app.close();
    process.exit(0);
  });

  process.on("SIGINT", async () => {
    logger.log("SIGINT signal received: closing HTTP server");
    await app.close();
    process.exit(0);
  });

  await app.listen(port, "0.0.0.0");

  const appLogger = new Logger("Bootstrap");
  appLogger.log(
    `🚀 Application is running on: http://localhost:${port}/${globalPrefix}`
  );
  appLogger.log(
    `📖 Swagger documentation: http://localhost:${port}/${globalPrefix}/docs`
  );
  appLogger.log(`📊 Metrics endpoint: http://localhost:${port}/metrics`);
}

bootstrap().catch((error) => {
  console.error("Failed to start application:", error);
  process.exit(1);
});
