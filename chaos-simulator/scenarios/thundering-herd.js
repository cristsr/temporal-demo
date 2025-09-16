const HttpClient = require("../utils/http-client");
const colors = require("colors");

class ThunderingHerdScenario {
  constructor(baseUrl) {
    this.httpClient = new HttpClient(baseUrl);
    this.name = "Thundering Herd";
    this.description =
      "Tests singleflight pattern by sending multiple concurrent requests to the same endpoint";
  }

  async execute(metricsCollector) {
    console.log(colors.yellow("🌪️  Executing Thundering Herd scenario..."));
    console.log(
      colors.gray(
        "   This tests if singleflight prevents multiple backend calls for identical requests",
      ),
    );

    const concurrentRequests = 50;
    const endpoint = "/products/popular/trending";
    const testId = `thundering-herd-${Date.now()}`;

    console.log(
      colors.blue(
        `   Sending ${concurrentRequests} concurrent requests to ${endpoint}`,
      ),
    );

    // Create identical requests simultaneously
    const requests = Array(concurrentRequests)
      .fill(null)
      .map((_, index) => {
        const startTime = Date.now();
        return this.httpClient
          .get(endpoint, {
            headers: {
              "X-Test-ID": testId,
              "X-Request-Index": index.toString(),
            },
          })
          .then((response) => {
            const duration = Date.now() - startTime;
            metricsCollector.recordRequest(true, duration, endpoint);
            return { success: true, index, duration, response: response.data };
          })
          .catch((error) => {
            const duration = Date.now() - startTime;
            metricsCollector.recordRequest(false, duration, endpoint, error);
            return { success: false, index, duration, error: error.message };
          });
      });

    // Execute all requests simultaneously
    console.log(colors.gray("   ⏳ Waiting for all requests to complete..."));
    const startTime = Date.now();
    const results = await Promise.all(requests);
    const totalDuration = Date.now() - startTime;

    // Analyze results
    const successful = results.filter((r) => r.success).length;
    const failed = results.length - successful;
    const durations = results.filter((r) => r.success).map((r) => r.duration);
    const avgDuration =
      durations.length > 0
        ? durations.reduce((a, b) => a + b, 0) / durations.length
        : 0;
    const maxDuration = durations.length > 0 ? Math.max(...durations) : 0;
    const minDuration = durations.length > 0 ? Math.min(...durations) : 0;

    // Check for singleflight effectiveness
    const singleflightEffective =
      this.analyzeSingleflightEffectiveness(durations);

    const insights = [];

    if (singleflightEffective) {
      insights.push(
        "✅ Singleflight is working - response times are consistent",
      );
    } else {
      insights.push(
        "⚠️  Singleflight might not be working optimally - high variance in response times",
      );
    }

    if (successful / results.length > 0.95) {
      insights.push("✅ High success rate indicates good error handling");
    }

    if (avgDuration < 1000) {
      insights.push(
        "✅ Fast average response time indicates effective caching",
      );
    }

    console.log(
      colors.green(
        `   ✅ Completed: ${successful}/${results.length} successful in ${totalDuration}ms`,
      ),
    );

    return {
      scenario: "thundering-herd",
      totalRequests: concurrentRequests,
      successful,
      failed,
      totalDuration,
      avgResponseTime: avgDuration,
      maxResponseTime: maxDuration,
      minResponseTime: minDuration,
      singleflightEffective,
      insights,
    };
  }

  analyzeSingleflightEffectiveness(durations) {
    if (durations.length < 2) return true;

    // Calculate coefficient of variation (std dev / mean)
    const mean = durations.reduce((a, b) => a + b, 0) / durations.length;
    const variance =
      durations.reduce((a, b) => a + Math.pow(b - mean, 2), 0) /
      durations.length;
    const stdDev = Math.sqrt(variance);
    const coefficientOfVariation = stdDev / mean;

    // If CV is low (< 0.3), singleflight is likely working well
    return coefficientOfVariation < 0.3;
  }
}

module.exports = ThunderingHerdScenario;
