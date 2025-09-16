import { SetMetadata } from "@nestjs/common";

export const METRICS_KEY = "metrics:config";

export interface MetricsConfig {
  track?: boolean;
  label?: string;
  customMetrics?: string[];
  recordTiming?: boolean;
  recordErrors?: boolean;
}

/**
 * Decorador para configurar métricas personalizadas en endpoints
 */
export const Metrics = (config: MetricsConfig = {}) => {
  const defaultConfig: MetricsConfig = {
    track: true,
    recordTiming: true,
    recordErrors: true,
    ...config,
  };

  return SetMetadata(METRICS_KEY, defaultConfig);
};

/**
 * Decorador para marcar endpoints que no deben ser trackeados
 */
export const NoMetrics = () => {
  return SetMetadata(METRICS_KEY, { track: false });
};

/**
 * Decorador para métricas de tiempo de ejecución
 */
export const TrackTiming = (label?: string) => {
  return SetMetadata(METRICS_KEY, {
    track: true,
    recordTiming: true,
    label: label || "default",
  });
};

/**
 * Decorador para métricas personalizadas
 */
export const CustomMetrics = (metrics: string[]) => {
  return SetMetadata(METRICS_KEY, {
    track: true,
    customMetrics: metrics,
  });
};
