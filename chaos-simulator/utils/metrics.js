const moment = require("moment");

class MetricsCollector {
  constructor() {
    this.reset();
  }

  reset() {
    this.metrics = {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      responseTimes: [],
      errorsByType: {},
      endpointStats: {},
      startTime: Date.now(),
      endTime: null,
    };
  }

  recordRequest(success, duration, endpoint, error = null) {
    this.metrics.totalRequests++;
    this.metrics.responseTimes.push(duration);

    // Initialize endpoint stats if not exists
    if (!this.metrics.endpointStats[endpoint]) {
      this.metrics.endpointStats[endpoint] = {
        requests: 0,
        successes: 0,
        failures: 0,
        avgResponseTime: 0,
        responseTimes: [],
      };
    }

    const endpointStat = this.metrics.endpointStats[endpoint];
    endpointStat.requests++;
    endpointStat.responseTimes.push(duration);

    if (success) {
      this.metrics.successfulRequests++;
      endpointStat.successes++;
    } else {
      this.metrics.failedRequests++;
      endpointStat.failures++;

      // Categorize error
      const errorType = this.categorizeError(error);
      this.metrics.errorsByType[errorType] =
        (this.metrics.errorsByType[errorType] || 0) + 1;
    }

    // Update endpoint average
    endpointStat.avgResponseTime =
      endpointStat.responseTimes.reduce((a, b) => a + b, 0) /
      endpointStat.responseTimes.length;

    // Keep only recent response times to manage memory
    if (this.metrics.responseTimes.length > 10000) {
      this.metrics.responseTimes = this.metrics.responseTimes.slice(-5000);
    }

    if (endpointStat.responseTimes.length > 1000) {
      endpointStat.responseTimes = endpointStat.responseTimes.slice(-500);
    }
  }

  categorizeError(error) {
    if (!error) return "unknown";

    const errorMessage =
      error.message?.toLowerCase() || error.toString().toLowerCase();

    if (
      errorMessage.includes("timeout") ||
      errorMessage.includes("econnaborted")
    ) {
      return "timeout";
    }
    if (
      errorMessage.includes("econnrefused") ||
      errorMessage.includes("enotfound")
    ) {
      return "connection";
    }
    if (
      errorMessage.includes("500") ||
      errorMessage.includes("internal server error")
    ) {
      return "server_error";
    }
    if (errorMessage.includes("502") || errorMessage.includes("bad gateway")) {
      return "bad_gateway";
    }
    if (
      errorMessage.includes("503") ||
      errorMessage.includes("service unavailable")
    ) {
      return "service_unavailable";
    }
    if (
      errorMessage.includes("504") ||
      errorMessage.includes("gateway timeout")
    ) {
      return "gateway_timeout";
    }
    if (
      errorMessage.includes("429") ||
      errorMessage.includes("too many requests")
    ) {
      return "rate_limit";
    }
    if (errorMessage.includes("400") || errorMessage.includes("bad request")) {
      return "client_error";
    }
    if (errorMessage.includes("401") || errorMessage.includes("unauthorized")) {
      return "unauthorized";
    }
    if (errorMessage.includes("404") || errorMessage.includes("not found")) {
      return "not_found";
    }
    if (errorMessage.includes("circuit") || errorMessage.includes("breaker")) {
      return "circuit_breaker";
    }

    return "other";
  }

  getMetrics() {
    this.metrics.endTime = Date.now();
    const duration = this.metrics.endTime - this.metrics.startTime;

    // Calculate percentiles
    const sortedTimes = [...this.metrics.responseTimes].sort((a, b) => a - b);

    const stats = {
      ...this.metrics,
      duration,
      successRate:
        this.metrics.totalRequests > 0
          ? `${((this.metrics.successfulRequests / this.metrics.totalRequests) * 100).toFixed(2)}%`
          : "0.00%",
      avgResponseTime:
        sortedTimes.length > 0
          ? sortedTimes.reduce((a, b) => a + b, 0) / sortedTimes.length
          : 0,
      medianResponseTime: this.calculatePercentile(sortedTimes, 50),
      p95ResponseTime: this.calculatePercentile(sortedTimes, 95),
      p99ResponseTime: this.calculatePercentile(sortedTimes, 99),
      maxResponseTime: sortedTimes.length > 0 ? Math.max(...sortedTimes) : 0,
      minResponseTime: sortedTimes.length > 0 ? Math.min(...sortedTimes) : 0,
      requestsPerSecond:
        duration > 0 ? (this.metrics.totalRequests / duration) * 1000 : 0,
    };

    // Add endpoint statistics
    stats.topEndpoints = Object.entries(this.metrics.endpointStats)
      .map(([endpoint, stat]) => ({
        endpoint,
        ...stat,
        successRate:
          stat.requests > 0
            ? ((stat.successes / stat.requests) * 100).toFixed(2) + "%"
            : "0%",
        p95ResponseTime: this.calculatePercentile(stat.responseTimes, 95),
      }))
      .sort((a, b) => b.requests - a.requests)
      .slice(0, 10);

    return stats;
  }

  calculatePercentile(sortedArray, percentile) {
    if (sortedArray.length === 0) return 0;

    const index = Math.ceil((percentile / 100) * sortedArray.length) - 1;
    return sortedArray[Math.max(0, Math.min(index, sortedArray.length - 1))];
  }

  // Real-time metrics for monitoring
  getCurrentMetrics() {
    const now = Date.now();
    const recentWindow = 10000; // Last 10 seconds

    const recentRequests =
      this.metrics.responseTimes.slice(-100).length; // Approximate recent requests

    return {
      timestamp: moment().format("YYYY-MM-DD HH:mm:ss"),
      currentRPS: recentRequests / (recentWindow / 1000),
      totalRequests: this.metrics.totalRequests,
      successfulRequests: this.metrics.successfulRequests,
      failedRequests: this.metrics.failedRequests,
      runningTime: now - this.metrics.startTime,
    };
  }

  // Export metrics in different formats
  exportPrometheusFormat() {
    const metrics = this.getMetrics();

    return [
      `# HELP chaos_total_requests Total number of requests made`,
      `# TYPE chaos_total_requests counter`,
      `chaos_total_requests ${metrics.totalRequests}`,
      ``,
      `# HELP chaos_successful_requests Total number of successful requests`,
      `# TYPE chaos_successful_requests counter`,
      `chaos_successful_requests ${metrics.successfulRequests}`,
      ``,
      `# HELP chaos_failed_requests Total number of failed requests`,
      `# TYPE chaos_failed_requests counter`,
      `chaos_failed_requests ${metrics.failedRequests}`,
      ``,
      `# HELP chaos_response_time_avg Average response time in milliseconds`,
      `# TYPE chaos_response_time_avg gauge`,
      `chaos_response_time_avg ${metrics.avgResponseTime}`,
      ``,
      `# HELP chaos_response_time_p95 95th percentile response time in milliseconds`,
      `# TYPE chaos_response_time_p95 gauge`,
      `chaos_response_time_p95 ${metrics.p95ResponseTime}`,
      ``,
    ].join("\n");
  }

  exportCSV() {
    const metrics = this.getMetrics();

    const headers = [
      "timestamp",
      "total_requests",
      "successful_requests",
      "failed_requests",
      "success_rate",
      "avg_response_time",
      "p95_response_time",
      "p99_response_time",
      "max_response_time",
      "min_response_time",
      "requests_per_second",
    ];

    const row = [
      moment().format("YYYY-MM-DD HH:mm:ss"),
      metrics.totalRequests,
      metrics.successfulRequests,
      metrics.failedRequests,
      metrics.successRate,
      metrics.avgResponseTime.toFixed(2),
      metrics.p95ResponseTime.toFixed(2),
      metrics.p99ResponseTime.toFixed(2),
      metrics.maxResponseTime,
      metrics.minResponseTime,
      metrics.requestsPerSecond.toFixed(2),
    ];

    return {
      headers: headers.join(","),
      row: row.join(","),
    };
  }
}

module.exports = MetricsCollector;
