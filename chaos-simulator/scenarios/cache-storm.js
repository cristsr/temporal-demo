const HttpClient = require("../utils/http-client");
const colors = require("colors");

class CacheStormScenario {
  constructor(baseUrl) {
    this.httpClient = new HttpClient(baseUrl);
    this.name = "Cache Invalidation Storm";
    this.description =
      "Tests cache rebuilding under high load after mass invalidation";
  }

  async execute(metricsCollector) {
    console.log(
      colors.yellow("🌊 Executing Cache Invalidation Storm scenario..."),
    );
    console.log(
      colors.gray(
        "   This tests cache rebuilding performance after mass invalidation",
      ),
    );

    // Phase 1: Populate cache
    console.log(colors.blue("   Phase 1: Populating cache..."));
    await this.populateCache(metricsCollector);

    // Wait for cache to be fully populated
    await this.sleep(2000);

    // Phase 2: Invalidate cache
    console.log(colors.blue("   Phase 2: Invalidating cache..."));
    await this.invalidateCache(metricsCollector);

    // Phase 3: Immediate high load to force cache rebuilding
    console.log(colors.blue("   Phase 3: High load during cache rebuild..."));
    const rebuildResults = await this.highLoadDuringRebuild(metricsCollector);

    // Phase 4: Measure recovery
    console.log(colors.blue("   Phase 4: Measuring cache recovery..."));
    const recoveryResults = await this.measureRecovery(metricsCollector);

    const insights = this.generateInsights(rebuildResults, recoveryResults);

    console.log(colors.green("   ✅ Cache storm scenario completed"));

    return {
      scenario: "cache-storm",
      phases: {
        rebuild: rebuildResults,
        recovery: recoveryResults,
      },
      insights,
    };
  }

  async populateCache(metricsCollector) {
    const endpoints = [
      "/products?category=electronics",
      "/products?category=books",
      "/products/popular/trending",
      "/products/inventory/low-stock",
    ];

    const populateRequests = endpoints.map((endpoint) =>
      this.httpClient
        .get(endpoint)
        .then((response) => {
          metricsCollector.recordRequest(true, 0, endpoint);
          return { success: true, endpoint };
        })
        .catch((error) => {
          metricsCollector.recordRequest(false, 0, endpoint, error);
          return { success: false, endpoint, error: error.message };
        }),
    );

    await Promise.all(populateRequests);
    console.log(colors.gray("     Cache populated with initial data"));
  }

  async invalidateCache(metricsCollector) {
    const invalidationTags = ["product", "catalog", "inventory"];

    const invalidationRequests = invalidationTags.map((tag) =>
      this.httpClient
        .post(`/system/cache/invalidate/${tag}`)
        .then((response) => {
          metricsCollector.recordRequest(true, 0, `/invalidate/${tag}`);
          return { success: true, tag };
        })
        .catch((error) => {
          metricsCollector.recordRequest(false, 0, `/invalidate/${tag}`, error);
          return { success: false, tag, error: error.message };
        }),
    );

    await Promise.all(invalidationRequests);
    console.log(colors.gray("     Cache invalidated"));
  }

  async highLoadDuringRebuild(metricsCollector) {
    const concurrentRequests = 30;
    const endpoints = [
      "/products?category=electronics&page=1",
      "/products?category=books&page=1",
      "/products/popular/trending?limit=20",
      "/products/inventory/low-stock?threshold=5",
    ];

    console.log(
      colors.gray(
        `     Sending ${concurrentRequests} requests during cache rebuild...`,
      ),
    );

    const requests = [];
    for (let i = 0; i < concurrentRequests; i++) {
      const endpoint = endpoints[i % endpoints.length];
      const startTime = Date.now();

      const request = this.httpClient
        .get(endpoint, {
          headers: {
            "X-Test-Phase": "cache-rebuild",
            "X-Request-Index": i.toString(),
          },
        })
        .then((response) => {
          const duration = Date.now() - startTime;
          metricsCollector.recordRequest(true, duration, endpoint);
          return { success: true, duration, endpoint };
        })
        .catch((error) => {
          const duration = Date.now() - startTime;
          metricsCollector.recordRequest(false, duration, endpoint, error);
          return { success: false, duration, endpoint, error: error.message };
        });

      requests.push(request);
    }

    const results = await Promise.all(requests);

    const successful = results.filter((r) => r.success).length;
    const durations = results.filter((r) => r.success).map((r) => r.duration);
    const avgDuration =
      durations.length > 0
        ? durations.reduce((a, b) => a + b, 0) / durations.length
        : 0;

    return {
      totalRequests: concurrentRequests,
      successful,
      failed: results.length - successful,
      avgResponseTime: avgDuration,
      p95ResponseTime: this.calculatePercentile(durations, 95),
    };
  }

  async measureRecovery(metricsCollector) {
    // Wait a bit for cache to recover
    await this.sleep(3000);

    const recoveryRequests = 10;
    const endpoint = "/products/popular/trending";

    console.log(
      colors.gray(
        `     Measuring recovery with ${recoveryRequests} requests...`,
      ),
    );

    const requests = Array(recoveryRequests)
      .fill(null)
      .map((_, index) => {
        const startTime = Date.now();
        return this.httpClient
          .get(endpoint, {
            headers: {
              "X-Test-Phase": "recovery",
              "X-Request-Index": index.toString(),
            },
          })
          .then((response) => {
            const duration = Date.now() - startTime;
            metricsCollector.recordRequest(true, duration, endpoint);
            return { success: true, duration };
          })
          .catch((error) => {
            const duration = Date.now() - startTime;
            metricsCollector.recordRequest(false, duration, endpoint, error);
            return { success: false, duration, error: error.message };
          });
      });

    const results = await Promise.all(requests);

    const successful = results.filter((r) => r.success).length;
    const durations = results.filter((r) => r.success).map((r) => r.duration);
    const avgDuration =
      durations.length > 0
        ? durations.reduce((a, b) => a + b, 0) / durations.length
        : 0;

    return {
      totalRequests: recoveryRequests,
      successful,
      avgResponseTime: avgDuration,
      cacheRecovered: avgDuration < 500, // Fast response indicates cache hit
    };
  }

  generateInsights(rebuildResults, recoveryResults) {
    const insights = [];

    if (rebuildResults.successful / rebuildResults.totalRequests > 0.8) {
      insights.push("✅ Good availability during cache rebuild");
    } else {
      insights.push(
        "⚠️  Low availability during cache rebuild - consider SWR improvements",
      );
    }

    if (rebuildResults.p95ResponseTime > 5000) {
      insights.push(
        "⚠️  High P95 response time during rebuild - cache miss handling needs optimization",
      );
    } else {
      insights.push("✅ Acceptable response times during cache rebuild");
    }

    if (recoveryResults.cacheRecovered) {
      insights.push(
        "✅ Cache recovered successfully - fast response times restored",
      );
    } else {
      insights.push(
        "⚠️  Cache recovery seems incomplete - check cache TTL settings",
      );
    }

    return insights;
  }

  calculatePercentile(values, percentile) {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const index = Math.ceil((percentile / 100) * sorted.length) - 1;
    return sorted[Math.max(0, index)];
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

module.exports = CacheStormScenario;
