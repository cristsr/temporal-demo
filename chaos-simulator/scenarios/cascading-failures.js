const HttpClient = require("../utils/http-client");
const colors = require("colors");

class CascadingFailuresScenario {
  constructor(baseUrl) {
    this.httpClient = new HttpClient(baseUrl);
    this.name = "Cascading Failures";
    this.description =
      "Tests circuit breakers and compensation patterns with simulated failures";
  }

  async execute(metricsCollector) {
    console.log(colors.yellow("💥 Executing Cascading Failures scenario..."));
    console.log(
      colors.gray("   This tests circuit breaker activation and recovery"),
    );

    const phases = [
      { name: "Normal Operations", failureRate: 0, requests: 10 },
      { name: "Gradual Failure Increase", failureRate: 0.2, requests: 20 },
      { name: "High Failure Rate", failureRate: 0.6, requests: 30 },
      { name: "Circuit Breaker Test", failureRate: 0.8, requests: 40 },
      { name: "Recovery Phase", failureRate: 0.1, requests: 20 },
    ];

    const results = [];

    for (let i = 0; i < phases.length; i++) {
      const phase = phases[i];
      console.log(
        colors.blue(
          `   Phase ${i + 1}: ${phase.name} (${(phase.failureRate * 100).toFixed(0)}% failure rate)`,
        ),
      );

      const phaseResult = await this.runPhase(phase, metricsCollector);
      results.push(phaseResult);

      // Brief pause between phases
      if (i < phases.length - 1) {
        await this.sleep(2000);
      }
    }

    const insights = this.generateInsights(results);

    console.log(colors.green("   ✅ Cascading failures scenario completed"));

    return {
      scenario: "cascading-failures",
      phases: results,
      insights,
    };
  }

  async runPhase(phase, metricsCollector) {
    const startTime = Date.now();

    // Create orders that might fail based on failure rate
    const requests = Array(phase.requests)
      .fill(null)
      .map((_, index) => {
        return this.createOrderRequest(
          index,
          phase.failureRate,
          metricsCollector,
        );
      });

    const results = await Promise.all(requests);
    const duration = Date.now() - startTime;

    const successful = results.filter((r) => r.success).length;
    const failed = results.length - successful;
    const durations = results.filter((r) => r.success).map((r) => r.duration);
    const avgDuration =
      durations.length > 0
        ? durations.reduce((a, b) => a + b, 0) / durations.length
        : 0;

    // Categorize failures
    const circuitBreakerFailures = results.filter(
      (r) => !r.success && r.error?.includes("circuit"),
    ).length;
    const timeoutFailures = results.filter(
      (r) => !r.success && r.error?.includes("timeout"),
    ).length;
    const otherFailures = failed - circuitBreakerFailures - timeoutFailures;

    console.log(
      colors.gray(
        `     Results: ${successful}/${phase.requests} successful, CB trips: ${circuitBreakerFailures}, Timeouts: ${timeoutFailures}`,
      ),
    );

    return {
      phase: phase.name,
      expectedFailureRate: phase.failureRate,
      totalRequests: phase.requests,
      successful,
      failed,
      actualFailureRate: failed / phase.requests,
      avgResponseTime: avgDuration,
      duration,
      failureBreakdown: {
        circuitBreaker: circuitBreakerFailures,
        timeout: timeoutFailures,
        other: otherFailures,
      },
    };
  }

  async createOrderRequest(index, failureRate, metricsCollector) {
    const startTime = Date.now();

    // Simulate different failure points
    const shouldSimulateFailure = Math.random() < failureRate;
    const failureType = shouldSimulateFailure
      ? this.getRandomFailureType()
      : null;

    const orderData = {
      customerId: `chaos-customer-${index}`,
      items: [
        {
          productId: `chaos-product-${index % 10}`,
          quantity: Math.floor(Math.random() * 3) + 1,
          unitPrice: Math.floor(Math.random() * 100) + 10,
        },
      ],
      shippingAddress: {
        street: `${Math.floor(Math.random() * 9999)} Chaos St`,
        city: "Test City",
        state: "TS",
        zipCode: "12345",
        country: "US",
      },
      paymentMethod: "credit_card",
      // Add metadata to trigger specific failures
      metadata: failureType ? { simulateFailure: failureType } : {},
    };

    try {
      const response = await this.httpClient.post("/orders", orderData, {
        timeout: 10000, // 10 second timeout
        headers: {
          "X-Test-Phase": "cascading-failure",
          "X-Request-Index": index.toString(),
          "X-Expected-Failure": failureType || "none",
        },
      });

      const duration = Date.now() - startTime;
      metricsCollector.recordRequest(true, duration, "/orders");

      return {
        success: true,
        index,
        duration,
        orderId: response.data?.data?.id,
      };
    } catch (error) {
      const duration = Date.now() - startTime;
      metricsCollector.recordRequest(false, duration, "/orders", error);

      return {
        success: false,
        index,
        duration,
        error: error.message,
        statusCode: error.response?.status,
      };
    }
  }

  getRandomFailureType() {
    const failureTypes = [
      "payment",
      "inventory",
      "shipping",
      "network",
      "database",
    ];
    return failureTypes[Math.floor(Math.random() * failureTypes.length)];
  }

  generateInsights(phases) {
    const insights = [];

    // Analyze circuit breaker effectiveness
    const highFailurePhase = phases.find((p) => p.expectedFailureRate >= 0.6);
    if (
      highFailurePhase &&
      highFailurePhase.failureBreakdown.circuitBreaker > 0
    ) {
      insights.push(
        "✅ Circuit breaker is activating under high failure rates",
      );
    } else if (highFailurePhase) {
      insights.push(
        "⚠️  Circuit breaker might not be tuned correctly - no trips detected",
      );
    }

    // Analyze recovery
    const recoveryPhase = phases[phases.length - 1];
    if (recoveryPhase && recoveryPhase.actualFailureRate < 0.3) {
      insights.push("✅ System recovered well after failure injection stopped");
    } else if (recoveryPhase) {
      insights.push(
        "⚠️  System recovery seems slow - check circuit breaker reset timeouts",
      );
    }

    // Analyze response times
    const normalPhase = phases[0];
    const highFailurePhase2 = phases.find((p) => p.expectedFailureRate >= 0.8);

    if (
      normalPhase &&
      highFailurePhase2 &&
      highFailurePhase2.avgResponseTime < normalPhase.avgResponseTime * 2
    ) {
      insights.push("✅ Response times remained stable during failures");
    } else {
      insights.push(
        "⚠️  Response times degraded significantly during failures",
      );
    }

    return insights;
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

module.exports = CascadingFailuresScenario;
