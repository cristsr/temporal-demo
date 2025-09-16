const HttpClient = require("../utils/http-client");
const colors = require("colors");

class NetworkPartitionScenario {
  constructor(baseUrl) {
    this.httpClient = new HttpClient(baseUrl);
    this.name = "Network Partition";
    this.description =
      "Simulates network issues like timeouts, slow responses, and intermittent connectivity";
  }

  async execute(metricsCollector) {
    console.log(colors.yellow("🔌 Executing Network Partition scenario..."));
    console.log(
      colors.gray(
        "   This simulates various network issues and tests timeout/retry behavior",
      ),
    );

    const networkConditions = [
      { name: "Normal Network", timeout: 5000, delay: 0, failureRate: 0 },
      { name: "Slow Network", timeout: 8000, delay: 2000, failureRate: 0.1 },
      {
        name: "Unstable Network",
        timeout: 3000,
        delay: 1000,
        failureRate: 0.3,
      },
      { name: "Poor Network", timeout: 2000, delay: 3000, failureRate: 0.5 },
      { name: "Failing Network", timeout: 1000, delay: 0, failureRate: 0.8 },
    ];

    const results = [];

    for (let i = 0; i < networkConditions.length; i++) {
      const condition = networkConditions[i];
      console.log(colors.blue(`   Condition ${i + 1}: ${condition.name}`));
      console.log(
        colors.gray(
          `     Timeout: ${condition.timeout}ms, Delay: ${condition.delay}ms, Failures: ${(condition.failureRate * 100).toFixed(0)}%`,
        ),
      );

      const conditionResult = await this.testNetworkCondition(
        condition,
        metricsCollector,
      );
      results.push(conditionResult);

      // Brief pause between conditions
      if (i < networkConditions.length - 1) {
        await this.sleep(2000);
      }
    }

    const insights = this.generateNetworkInsights(results);

    console.log(colors.green("   ✅ Network partition scenario completed"));

    return {
      scenario: "network-partition",
      conditions: results,
      insights,
    };
  }

  async testNetworkCondition(condition, metricsCollector) {
    const requestsPerCondition = 20;
    const requests = [];

    for (let i = 0; i < requestsPerCondition; i++) {
      const request = this.createNetworkRequest(condition, i, metricsCollector);
      requests.push(request);

      // Stagger requests slightly to simulate real traffic
      if (i < requestsPerCondition - 1) {
        await this.sleep(200);
      }
    }

    // Wait for all requests to complete
    const results = await Promise.allSettled(requests);

    // Process results
    const successful = results.filter(
      (r) => r.status === "fulfilled" && r.value.success,
    ).length;
    const failed = requestsPerCondition - successful;
    const timeouts = results.filter(
      (r) =>
        r.status === "fulfilled" &&
        !r.value.success &&
        r.value.error?.toLowerCase().includes("timeout"),
    ).length;

    const durations = results
      .filter((r) => r.status === "fulfilled" && r.value.success)
      .map((r) => r.value.duration);

    const avgDuration =
      durations.length > 0
        ? durations.reduce((a, b) => a + b, 0) / durations.length
        : 0;

    const p95Duration =
      durations.length > 0 ? this.percentile(durations, 95) : 0;

    console.log(
      colors.gray(
        `     Results: ${successful}/${requestsPerCondition} successful, ` +
          `${timeouts} timeouts, Avg: ${avgDuration.toFixed(0)}ms`,
      ),
    );

    return {
      condition: condition.name,
      settings: condition,
      totalRequests: requestsPerCondition,
      successful,
      failed,
      timeouts,
      successRate: successful / requestsPerCondition,
      avgResponseTime: avgDuration,
      p95ResponseTime: p95Duration,
    };
  }

  async createNetworkRequest(condition, index, metricsCollector) {
    const startTime = Date.now();
    const endpoint = "/products/popular/trending";

    // Simulate network delay
    if (condition.delay > 0) {
      await this.sleep(Math.random() * condition.delay);
    }

    // Simulate network failure
    if (Math.random() < condition.failureRate) {
      const duration = Date.now() - startTime;
      metricsCollector.recordRequest(
        false,
        duration,
        endpoint,
        new Error("Simulated network failure"),
      );
      return {
        success: false,
        duration,
        error: "Simulated network failure",
        index,
      };
    }

    try {
      const response = await this.httpClient.get(endpoint, {
        timeout: condition.timeout,
        headers: {
          "X-Network-Condition": condition.name,
          "X-Request-Index": index.toString(),
        },
      });

      const duration = Date.now() - startTime;
      metricsCollector.recordRequest(true, duration, endpoint);

      return {
        success: true,
        duration,
        index,
        statusCode: response.status,
      };
    } catch (error) {
      const duration = Date.now() - startTime;
      metricsCollector.recordRequest(false, duration, endpoint, error);

      const isTimeout =
        error.code === "ECONNABORTED" ||
        error.message.toLowerCase().includes("timeout");

      return {
        success: false,
        duration,
        error: error.message,
        isTimeout,
        index,
        statusCode: error.response?.status,
      };
    }
  }

  generateNetworkInsights(results) {
    const insights = [];

    // Analyze timeout handling
    const conditionsWithTimeouts = results.filter((r) => r.timeouts > 0);
    if (conditionsWithTimeouts.length > 0) {
      insights.push(
        "✅ Timeout mechanisms are working - requests are timing out as expected",
      );
    }

    // Check if system gracefully degrades
    const normalCondition = results.find(
      (r) => r.condition === "Normal Network",
    );
    const poorCondition = results.find((r) => r.condition === "Poor Network");

    if (normalCondition && poorCondition) {
      const degradationRatio =
        poorCondition.successRate / normalCondition.successRate;
      if (degradationRatio > 0.3) {
        // Still achieving 30% of normal success rate
        insights.push(
          "✅ System degrades gracefully under poor network conditions",
        );
      } else {
        insights.push(
          "⚠️  System struggles significantly under poor network conditions",
        );
      }
    }

    // Analyze response time consistency
    const slowCondition = results.find((r) => r.condition === "Slow Network");
    if (slowCondition && normalCondition) {
      const responseTimeIncrease =
        slowCondition.avgResponseTime / normalCondition.avgResponseTime;
      if (responseTimeIncrease < 5) {
        // Less than 5x increase
        insights.push(
          "✅ Response times scale reasonably with network conditions",
        );
      } else {
        insights.push(
          "⚠️  Response times increase dramatically with network latency",
        );
      }
    }

    // Check retry effectiveness
    const unstableCondition = results.find(
      (r) => r.condition === "Unstable Network",
    );
    if (unstableCondition && unstableCondition.successRate > 0.5) {
      insights.push(
        "✅ Retry mechanisms are helping maintain service under unstable conditions",
      );
    } else if (unstableCondition) {
      insights.push(
        "⚠️  Retry mechanisms might need tuning for unstable network conditions",
      );
    }

    // Overall resilience assessment
    const averageSuccessRate =
      results.reduce((sum, r) => sum + r.successRate, 0) / results.length;
    if (averageSuccessRate > 0.7) {
      insights.push("✅ Good overall network resilience");
    } else {
      insights.push(
        "⚠️  Network resilience needs improvement - consider circuit breakers and fallbacks",
      );
    }

    return insights;
  }

  percentile(sortedArray, p) {
    if (sortedArray.length === 0) return 0;
    const index = Math.ceil((p / 100) * sortedArray.length) - 1;
    return sortedArray[Math.max(0, Math.min(index, sortedArray.length - 1))];
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

module.exports = NetworkPartitionScenario;
