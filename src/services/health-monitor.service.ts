// src/services/health-monitor.service.ts
import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from "@nestjs/common";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { Cron, CronExpression } from "@nestjs/schedule";

export interface ServiceHealthEvent {
  service: string;
  previousStatus: string;
  currentStatus: string;
  timestamp: Date;
  metadata?: any;
}

export interface HealthMetrics {
  service: string;
  uptime: number;
  downtime: number;
  availability: number;
  lastFailure?: Date;
  failureCount: number;
  avgResponseTime?: number;
}

@Injectable()
export class HealthMonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HealthMonitorService.name);
  private readonly healthHistory = new Map<string, HealthMetrics>();
  private readonly activeAlerts = new Map<string, Date>();
  private monitoringInterval: ReturnType<typeof setInterval>;
  private readonly serviceStartTimes = new Map<string, Date>();

  constructor(private readonly eventEmitter: EventEmitter2) {}

  onModuleInit() {
    this.startMonitoring();
  }

  onModuleDestroy() {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
    }
  }

  private startMonitoring() {
    this.logger.log("Starting health monitoring service");

    // Real-time monitoring every 3 seconds
    this.monitoringInterval = setInterval(() => {
      this.performHealthCheck();
    }, 3000);
  }

  private async performHealthCheck() {
    // Emit event for services to report their health
    this.eventEmitter.emit("health.check.request", {
      timestamp: new Date(),
      requestId: Math.random().toString(36).substring(7),
    });
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async generateHealthReport() {
    const report = {
      timestamp: new Date(),
      services: Array.from(this.healthHistory.entries()).map(
        ([service, metrics]) => ({
          service,
          ...metrics,
        }),
      ),
      activeAlerts: Array.from(this.activeAlerts.entries()).map(
        ([service, since]) => ({
          service,
          alertingSince: since,
          duration: Date.now() - since.getTime(),
        }),
      ),
    };

    this.logger.log("Health Report:", JSON.stringify(report, null, 2));

    // Emit report event
    this.eventEmitter.emit("health.report.generated", report);

    return report;
  }

  recordServiceHealth(
    service: string,
    status: "healthy" | "degraded" | "failed",
    responseTime?: number,
  ) {
    const now = new Date();

    if (!this.serviceStartTimes.has(service)) {
      this.serviceStartTimes.set(service, now);
    }

    let metrics = this.healthHistory.get(service) || {
      service,
      uptime: 0,
      downtime: 0,
      availability: 100,
      failureCount: 0,
      avgResponseTime: 0,
    };

    // Update metrics based on status
    const startTime = this.serviceStartTimes.get(service)!;
    const totalTime = now.getTime() - startTime.getTime();

    if (status === "failed") {
      metrics.failureCount++;
      metrics.lastFailure = now;

      // Create alert if not exists
      if (!this.activeAlerts.has(service)) {
        this.activeAlerts.set(service, now);
        this.emitHealthAlert(service, "failed");
      }
    } else {
      // Clear alert if service recovered
      if (this.activeAlerts.has(service)) {
        this.activeAlerts.delete(service);
        this.emitHealthAlert(service, "recovered");
      }
    }

    // Calculate availability
    if (status === "healthy") {
      metrics.uptime += 3000; // 3 seconds per check
    } else {
      metrics.downtime += 3000;
    }

    metrics.availability =
      totalTime > 0 ? (metrics.uptime / totalTime) * 100 : 100;

    // Update average response time
    if (responseTime !== undefined) {
      if (metrics.avgResponseTime === 0) {
        metrics.avgResponseTime = responseTime;
      } else {
        metrics.avgResponseTime = (metrics.avgResponseTime + responseTime) / 2;
      }
    }

    this.healthHistory.set(service, metrics);
  }

  private emitHealthAlert(service: string, type: "failed" | "recovered") {
    const alert = {
      service,
      type,
      timestamp: new Date(),
      message:
        type === "failed"
          ? `Service ${service} has failed`
          : `Service ${service} has recovered`,
    };

    this.logger.warn(`Health Alert: ${alert.message}`);
    this.eventEmitter.emit("health.alert", alert);
  }

  getServiceMetrics(service: string): HealthMetrics | undefined {
    return this.healthHistory.get(service);
  }

  getAllMetrics(): HealthMetrics[] {
    return Array.from(this.healthHistory.values());
  }

  getActiveAlerts() {
    return Array.from(this.activeAlerts.entries()).map(([service, since]) => ({
      service,
      since,
      duration: Date.now() - since.getTime(),
    }));
  }

  isServiceHealthy(service: string): boolean {
    return !this.activeAlerts.has(service);
  }

  getSystemHealth(): "healthy" | "degraded" | "critical" {
    const alertCount = this.activeAlerts.size;
    const totalServices = this.healthHistory.size;

    if (alertCount === 0) return "healthy";
    if (alertCount < totalServices / 2) return "degraded";
    return "critical";
  }
}
