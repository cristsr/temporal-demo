const express = require("express");
const axios = require("axios");
const app = express();

app.use(express.json());

console.log("🔥 Chaos Engineering Simulator Starting...");

class ChaosSimulator {
  constructor() {
    this.baseUrl = process.env.TARGET_HOST
      ? `http://${process.env.TARGET_HOST}:${process.env.TARGET_PORT || 3000}/api`
      : "http://resilience-app:3000/api";

    this.metrics = {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      averageResponseTime: 0,
      responseTimes: [],
      errorsByType: {},
    };

    console.log(`🎯 Target URL: ${this.baseUrl}`);
  }

  async makeRequest(method, endpoint, data = null, requestId = null) {
    const startTime = Date.now();

    try {
      const config = {
        method,
        url: `${this.baseUrl}${endpoint}`,
        timeout: 30000,
        headers: {
          "X-Chaos-Test": "true",
          "X-Request-Id":
            requestId ||
            `chaos-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        },
      };

      if (data && (method === "POST" || method === "PUT")) {
        config.data = data;
      } else if (data && method === "GET") {
        config.params = data;
      }

      const response = await axios(config);
      const duration = Date.now() - startTime;

      this.recordMetrics(true, duration);
      return {
        success: true,
        data: response.data,
        duration,
        status: response.status,
      };
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorType = error.code || error.response?.status || "unknown";

      this.recordMetrics(false, duration, errorType);
      return {
        success: false,
        error: error.message,
        errorType,
        duration,
        status: error.response?.status,
      };
    }
  }

  recordMetrics(success, duration, errorType = null) {
    this.metrics.totalRequests++;

    if (success) {
      this.metrics.successfulRequests++;
    } else {
      this.metrics.failedRequests++;
      if (errorType) {
        this.metrics.errorsByType[errorType] =
          (this.metrics.errorsByType[errorType] || 0) + 1;
      }
    }

    this.metrics.responseTimes.push(duration);

    // Keep only last 1000 measurements
    if (this.metrics.responseTimes.length > 1000) {
      this.metrics.responseTimes.shift();
    }

    // Recalculate average
    this.metrics.averageResponseTime =
      this.metrics.responseTimes.reduce((a, b) => a + b, 0) /
      this.metrics.responseTimes.length;
  }

  async thunderingHerd() {
    console.log("🌪️  Starting Thundering Herd scenario...");

    const requests = Array(50)
      .fill(null)
      .map((_, i) =>
        this.makeRequest(
          "GET",
          "/products/popular/trending",
          null,
          `thundering-herd-${i}`,
        ),
      );

    const results = await Promise.allSettled(requests);
    const successful = results.filter(
      (r) => r.status === "fulfilled" && r.value.success,
    ).length;

    console.log(
      `✅ Thundering Herd completed: ${successful}/${results.length} successful`,
    );
    return { scenario: "thundering-herd", total: results.length, successful };
  }

  async cacheStorm() {
    console.log("🌊 Starting Cache Storm scenario...");

    // First populate cache
    await Promise.all([
      this.makeRequest("GET", "/products?category=electronics"),
      this.makeRequest("GET", "/products?category=books"),
      this.makeRequest("GET", "/products/popular/trending"),
    ]);

    await this.sleep(2000);

    // Then bombard with requests while invalidating
    const requests = Array(30)
      .fill(null)
      .map((_, i) =>
        this.makeRequest(
          "GET",
          "/products",
          { category: "electronics", page: (i % 5) + 1 },
          `cache-storm-${i}`,
        ),
      );

    const results = await Promise.allSettled(requests);
    const successful = results.filter(
      (r) => r.status === "fulfilled" && r.value.success,
    ).length;

    console.log(
      `✅ Cache Storm completed: ${successful}/${results.length} successful`,
    );
    return { scenario: "cache-storm", total: results.length, successful };
  }

  async cascadingFailures() {
    console.log("💥 Starting Cascading Failures scenario...");

    const requests = Array(20)
      .fill(null)
      .map((_, i) =>
        this.makeRequest(
          "POST",
          "/orders",
          {
            customerId: `chaos-customer-${i}`,
            items: [{ productId: `prod-${i}`, quantity: 1, unitPrice: 100 }],
            shippingAddress: { street: "123 Chaos St", city: "Test City" },
            paymentMethod: "credit_card",
          },
          `cascading-${i}`,
        ),
      );

    const results = await Promise.allSettled(requests);
    const successful = results.filter(
      (r) => r.status === "fulfilled" && r.value.success,
    ).length;

    console.log(
      `✅ Cascading Failures completed: ${successful}/${results.length} successful`,
    );
    return {
      scenario: "cascading-failures",
      total: results.length,
      successful,
    };
  }

  async loadTest() {
    console.log("📈 Starting Load Test scenario...");

    const requests = [];
    const maxConcurrency = 100;

    for (
      let concurrency = 10;
      concurrency <= maxConcurrency;
      concurrency += 10
    ) {
      console.log(`Testing with ${concurrency} concurrent requests`);

      const batch = Array(concurrency)
        .fill(null)
        .map((_, i) => this.makeRandomRequest(`load-test-${concurrency}-${i}`));

      requests.push(...batch);
      await this.sleep(1000);
    }

    const results = await Promise.allSettled(requests);
    const successful = results.filter(
      (r) => r.status === "fulfilled" && r.value.success,
    ).length;

    console.log(
      `✅ Load Test completed: ${successful}/${results.length} successful`,
    );
    return { scenario: "load-test", total: results.length, successful };
  }

  async networkPartition() {
    console.log("🔌 Starting Network Partition scenario...");

    const requests = Array(20)
      .fill(null)
      .map((_, i) => this.makeRequestWithDelay(`network-partition-${i}`));

    const results = await Promise.allSettled(requests);
    const successful = results.filter(
      (r) => r.status === "fulfilled" && r.value.success,
    ).length;

    console.log(
      `✅ Network Partition completed: ${successful}/${results.length} successful`,
    );
    return { scenario: "network-partition", total: results.length, successful };
  }

  async makeRandomRequest(requestId) {
    const endpoints = [
      { method: "GET", path: "/products", weight: 40 },
      { method: "GET", path: "/products/popular/trending", weight: 30 },
      { method: "GET", path: "/system/health", weight: 30 },
    ];

    const totalWeight = endpoints.reduce((sum, ep) => sum + ep.weight, 0);
    const random = Math.random() * totalWeight;
    let currentWeight = 0;

    for (const endpoint of endpoints) {
      currentWeight += endpoint.weight;
      if (random <= currentWeight) {
        return this.makeRequest(
          endpoint.method,
          endpoint.path,
          null,
          requestId,
        );
      }
    }
  }

  async makeRequestWithDelay(requestId) {
    // Simulate network issues with random delays
    const delay = Math.random() * 3000 + 1000; // 1-4 seconds
    await this.sleep(delay);
    return this.makeRequest("GET", "/products", null, requestId);
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  getMetrics() {
    const totalRequests = this.metrics.totalRequests;
    const successRate =
      totalRequests > 0
        ? (this.metrics.successfulRequests / totalRequests) * 100
        : 0;

    return {
      ...this.metrics,
      successRate: successRate.toFixed(2) + "%",
    };
  }
}

const chaosSimulator = new ChaosSimulator();

// Routes
app.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    target: chaosSimulator.baseUrl,
  });
});

app.get("/metrics", (req, res) => {
  res.json(chaosSimulator.getMetrics());
});

app.post("/scenarios/thundering-herd", async (req, res) => {
  try {
    const result = await chaosSimulator.thunderingHerd();
    res.json({
      success: true,
      message: "Thundering herd scenario completed",
      result,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post("/scenarios/cache-storm", async (req, res) => {
  try {
    const result = await chaosSimulator.cacheStorm();
    res.json({
      success: true,
      message: "Cache storm scenario completed",
      result,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post("/scenarios/cascading-failures", async (req, res) => {
  try {
    const result = await chaosSimulator.cascadingFailures();
    res.json({
      success: true,
      message: "Cascading failures scenario completed",
      result,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post("/scenarios/load-test", async (req, res) => {
  try {
    const result = await chaosSimulator.loadTest();
    res.json({
      success: true,
      message: "Load test scenario completed",
      result,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post("/scenarios/network-partition", async (req, res) => {
  try {
    const result = await chaosSimulator.networkPartition();
    res.json({
      success: true,
      message: "Network partition scenario completed",
      result,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post("/scenarios/all", async (req, res) => {
  try {
    console.log("🚀 Starting comprehensive chaos testing...");

    const results = [];

    results.push(await chaosSimulator.thunderingHerd());
    await chaosSimulator.sleep(5000);

    results.push(await chaosSimulator.cacheStorm());
    await chaosSimulator.sleep(5000);

    results.push(await chaosSimulator.cascadingFailures());
    await chaosSimulator.sleep(5000);

    results.push(await chaosSimulator.networkPartition());

    console.log("✅ All chaos scenarios completed!");
    res.json({
      success: true,
      message: "All chaos scenarios completed",
      results,
      finalMetrics: chaosSimulator.getMetrics(),
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🔥 Chaos Simulator running on port ${PORT}`);
  console.log("Available endpoints:");
  console.log("  GET  /health - Health check");
  console.log("  GET  /metrics - Current metrics");
  console.log("  POST /scenarios/thundering-herd - Thundering herd test");
  console.log("  POST /scenarios/cache-storm - Cache invalidation storm");
  console.log("  POST /scenarios/cascading-failures - Cascading failures test");
  console.log("  POST /scenarios/load-test - Load increase test");
  console.log(
    "  POST /scenarios/network-partition - Network issues simulation",
  );
  console.log("  POST /scenarios/all - Run all scenarios");
});
