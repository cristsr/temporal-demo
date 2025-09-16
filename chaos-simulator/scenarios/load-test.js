const HttpClient = require("../utils/http-client");
const colors = require("colors");

class LoadTestScenario {
  constructor(baseUrl) {
    this.httpClient = new HttpClient(baseUrl);
    this.name = "Load Testing";
    this.description =
      "Gradually increases load to find system limits and performance degradation points";
  }

  async execute(metricsCollector) {
    console.log(colors.yellow("📈 Executing Load Test scenario..."));
    console.log(
      colors.gray(
        "   This gradually increases load to identify performance limits",
      ),
    );

    const loadLevels = [
      { name: "Baseline", concurrency: 5, duration: 15000 }, // 15s
      { name: "Light Load", concurrency: 15, duration: 20000 }, // 20s
      { name: "Medium Load", concurrency: 30, duration: 25000 }, // 25s
      { name: "Heavy Load", concurrency: 50, duration: 20000 }, // 20s
      { name: "Stress Test", concurrency: 80, duration: 15000 }, // 15s
      { name: "Peak Load", concurrency: 100, duration: 10000 }, // 10s
    ];

    const results = [];
    let systemLimitReached = false;

    for (let i = 0; i < loadLevels.length; i++) {
      const level = loadLevels[i];
      console.log(
        colors.blue(
          `   Level ${i + 1}: ${level.name} (${level.concurrency} concurrent users)`,
        ),
      );

      const startTime = Date.now();
      const levelResult = await this.runLoadLevel(level, metricsCollector);
      const actualDuration = Date.now() - startTime;

      levelResult.actualDuration = actualDuration;
      results.push(levelResult);

      // Check if system is showing signs of stress
      const errorRate = levelResult.failed / levelResult.totalRequests;
      const avgResponseTime = levelResult.avgResponseTime;

      if (errorRate > 0.15 || avgResponseTime > 10000) {
        // 15% error rate or 10s response time
        systemLimitReached = true;
        console.log(
          colors.red(`     ⚠️  System stress detected at ${level.name}`),
        );
      }

      // Cool down period between levels
      if (i < loadLevels.length - 1) {
        console.log(colors.gray("     😴 Cooling down..."));
        await this.sleep(5000);
      }

      // Skip higher levels if system is already struggling
      if (systemLimitReached && errorRate > 0.3) {
        console.log(
          colors.yellow("     🛑 Stopping load test - system is struggling"),
        );
        break;
      }
    }

    const insights = this.generateLoadTestInsights(results);

    console.log(colors.green("   ✅ Load test completed"));

    return {
      scenario: "load-test",
      levels: results,
      systemLimitReached,
      insights,
    };
  }

  async runLoadLevel(level, metricsCollector) {
    const { concurrency, duration, name } = level;
    const startTime = Date.now();
    const endTime = startTime + duration;

    const activeRequests = [];
    let requestCount = 0;
    let completedRequests = [];

    // Function to create a single request
    const createRequest = () => {
      const reqStartTime = Date.now();
      const endpoint = this.getRandomEndpoint();
      requestCount++;

      return this.httpClient
        .get(endpoint, {
          headers: {
            "X-Load-Level": name,
            "X-Request-ID": `load-${requestCount}-${Date.now()}`,
          },
          timeout: 15000,
        })
        .then((response) => {
          const reqDuration = Date.now() - reqStartTime;
          metricsCollector.recordRequest(true, reqDuration, endpoint);
          return { success: true, duration: reqDuration, endpoint };
        })
        .catch((error) => {
          const reqDuration = Date.now() - reqStartTime;
          metricsCollector.recordRequest(false, reqDuration, endpoint, error);
          return {
            success: false,
            duration: reqDuration,
            endpoint,
            error: error.message,
            statusCode: error.response?.status,
          };
        });
    };

    // Maintain concurrency level throughout the duration
    while (Date.now() < endTime) {
      // Add new requests to maintain concurrency
      while (activeRequests.length < concurrency && Date.now() < endTime) {
        const request = createRequest();
        activeRequests.push(request);

        // Remove completed requests
        request
          .then((result) => {
            completedRequests.push(result);
            const index = activeRequests.indexOf(request);
            if (index > -1) {
              activeRequests.splice(index, 1);
            }
          })
          .catch(() => {
            // Error already handled in createRequest
            const index = activeRequests.indexOf(request);
            if (index > -1) {
              activeRequests.splice(index, 1);
            }
          });

        // Small delay between starting requests to avoid overwhelming
        await this.sleep(50);
      }

      // Brief pause to check status
      await this.sleep(100);
    }

    // Wait for remaining requests to complete (with timeout)
    console.log(
      colors.gray(
        `     ⏳ Waiting for ${activeRequests.length} remaining requests...`,
      ),
    );

    try {
      await Promise.race([
        Promise.all(activeRequests),
        this.sleep(10000), // 10 second timeout for remaining requests
      ]);
    } catch (error) {
      console.log(
        colors.yellow("     ⚠️  Some requests timed out during cleanup"),
      );
    }

    // Analyze results
    const successful = completedRequests.filter((r) => r.success).length;
    const failed = completedRequests.length - successful;
    const durations = completedRequests
      .filter((r) => r.success)
      .map((r) => r.duration);

    const stats = this.calculateStats(durations);

    // Calculate throughput (requests per second)
    const actualDuration = Date.now() - startTime;
    const throughput = (completedRequests.length / actualDuration) * 1000;

    console.log(
      colors.gray(
        `     Results: ${successful}/${completedRequests.length} successful, ` +
          `Avg: ${stats.avg.toFixed(0)}ms, P95: ${stats.p95.toFixed(0)}ms, ` +
          `Throughput: ${throughput.toFixed(1)} req/s`,
      ),
    );

    return {
      level: name,
      concurrency,
      plannedDuration: duration,
      totalRequests: completedRequests.length,
      successful,
      failed,
      errorRate: failed / completedRequests.length,
      throughput,
      ...stats,
    };
  }

  getRandomEndpoint() {
    const endpoints = [
      "/products?page=1&limit=20",
      "/products?category=electronics&page=1",
      "/products?category=books&page=1",
      "/products/popular/trending?limit=10",
      "/products/inventory/low-stock?threshold=10",
      "/system/health",
    ];

    // Weight the endpoints to simulate realistic traffic
    const weights = [0.3, 0.15, 0.15, 0.2, 0.1, 0.1];

    let random = Math.random();
    for (let i = 0; i < endpoints.length; i++) {
      random -= weights[i];
      if (random <= 0) {
        return endpoints[i];
      }
    }

    return endpoints[0]; // fallback
  }

  calculateStats(durations) {
    if (durations.length === 0) {
      return {
        avg: 0,
        min: 0,
        max: 0,
        p50: 0,
        p95: 0,
        p99: 0,
      };
    }

    const sorted = [...durations].sort((a, b) => a - b);
    const sum = durations.reduce((a, b) => a + b, 0);

    return {
      avg: sum / durations.length,
      min: sorted[0],
      max: sorted[sorted.length - 1],
      p50: this.percentile(sorted, 50),
      p95: this.percentile(sorted, 95),
      p99: this.percentile(sorted, 99),
    };
  }

  percentile(sortedArray, p) {
    if (sortedArray.length === 0) return 0;
    const index = Math.ceil((p / 100) * sortedArray.length) - 1;
    return sortedArray[Math.max(0, Math.min(index, sortedArray.length - 1))];
  }

  generateLoadTestInsights(results) {
    const insights = [];

    // Find performance degradation point
    let degradationPoint = null;
    for (let i = 1; i < results.length; i++) {
      const current = results[i];
      const previous = results[i - 1];

      // Check for significant response time increase or error rate increase
      const responseTimeIncrease = current.p95 > previous.p95 * 2;
      const errorRateIncrease =
        current.errorRate > previous.errorRate * 3 && current.errorRate > 0.05;

      if (responseTimeIncrease || errorRateIncrease) {
        degradationPoint = current.level;
        break;
      }
    }

    if (degradationPoint) {
      insights.push(
        `⚠️  Performance degradation detected at ${degradationPoint}`,
      );
    } else {
      insights.push(
        "✅ System maintained good performance across all load levels",
      );
    }

    // Analyze throughput scaling
    const maxThroughput = Math.max(...results.map((r) => r.throughput));
    const maxThroughputLevel = results.find(
      (r) => r.throughput === maxThroughput,
    );
    insights.push(
      `📊 Peak throughput: ${maxThroughput.toFixed(1)} req/s at ${maxThroughputLevel.level}`,
    );

    // Check error rates
    const highErrorRateResults = results.filter((r) => r.errorRate > 0.1);
    if (highErrorRateResults.length > 0) {
      insights.push(
        `⚠️  High error rates (>10%) detected in ${highErrorRateResults.length} load levels`,
      );
    } else {
      insights.push("✅ Error rates remained low across all load levels");
    }

    // Analyze response time consistency
    const responseTimeVariability = results.map((r) => r.p95 / r.avg);
    const avgVariability =
      responseTimeVariability.reduce((a, b) => a + b, 0) /
      responseTimeVariability.length;

    if (avgVariability < 3) {
      insights.push("✅ Response times are consistent (low P95/avg ratio)");
    } else {
      insights.push(
        "⚠️  High response time variability detected - check for resource contention",
      );
    }

    return insights;
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

module.exports = LoadTestScenario;
