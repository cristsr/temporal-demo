const axios = require("axios");
const colors = require("colors");

class HttpClient {
  constructor(baseURL) {
    this.baseURL = baseURL;
    this.client = axios.create({
      baseURL,
      timeout: 30000, // Default 30 second timeout
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Chaos-Simulator/1.0",
        Accept: "application/json",
      },
    });

    this.setupInterceptors();
    this.requestCount = 0;
    this.debugMode = process.env.CHAOS_DEBUG === "true";
  }

  setupInterceptors() {
    // Request interceptor
    this.client.interceptors.request.use(
      (config) => {
        this.requestCount++;
        config.metadata = {
          startTime: Date.now(),
          requestId: this.requestCount,
        };

        if (this.debugMode) {
          console.log(
            colors.gray(
              `→ ${config.method.toUpperCase()} ${config.url} [${config.metadata.requestId}]`,
            ),
          );
        }

        return config;
      },
      (error) => {
        if (this.debugMode) {
          console.log(colors.red("→ Request setup error:", error.message));
        }
        return Promise.reject(error);
      },
    );

    // Response interceptor
    this.client.interceptors.response.use(
      (response) => {
        const duration = Date.now() - response.config.metadata.startTime;
        const requestId = response.config.metadata.requestId;

        if (this.debugMode) {
          console.log(
            colors.green(
              `← ${response.status} ${response.config.method.toUpperCase()} ${response.config.url} ` +
                `[${requestId}] ${duration}ms`,
            ),
          );
        }

        response.metadata = {
          duration,
          requestId,
          cached: response.headers["x-cache-status"] === "hit",
        };

        return response;
      },
      (error) => {
        const duration = error.config
          ? Date.now() - error.config.metadata?.startTime
          : 0;
        const requestId = error.config?.metadata?.requestId || "unknown";
        const status = error.response?.status || "ERR";

        if (this.debugMode) {
          console.log(
            colors.red(
              `← ${status} ${error.config?.method?.toUpperCase() || "REQ"} ${error.config?.url || "unknown"} ` +
                `[${requestId}] ${duration}ms - ${error.message}`,
            ),
          );
        }

        // Add metadata to error for metrics
        error.metadata = {
          duration,
          requestId,
          errorType: this.categorizeError(error),
        };

        return Promise.reject(error);
      },
    );
  }

  categorizeError(error) {
    if (error.code === "ECONNABORTED") return "timeout";
    if (error.code === "ECONNREFUSED") return "connection_refused";
    if (error.code === "ENOTFOUND") return "dns_error";
    if (error.code === "ECONNRESET") return "connection_reset";

    const status = error.response?.status;
    if (status >= 500) return "server_error";
    if (status >= 400) return "client_error";

    return "network_error";
  }

  async get(endpoint, config = {}) {
    try {
      const response = await this.client.get(endpoint, {
        ...config,
        headers: {
          ...config.headers,
          "X-Chaos-Method": "GET",
        },
      });
      return response;
    } catch (error) {
      throw this.enhanceError(error, "GET", endpoint);
    }
  }

  async post(endpoint, data = {}, config = {}) {
    try {
      const response = await this.client.post(endpoint, data, {
        ...config,
        headers: {
          ...config.headers,
          "X-Chaos-Method": "POST",
        },
      });
      return response;
    } catch (error) {
      throw this.enhanceError(error, "POST", endpoint);
    }
  }

  async put(endpoint, data = {}, config = {}) {
    try {
      const response = await this.client.put(endpoint, data, {
        ...config,
        headers: {
          ...config.headers,
          "X-Chaos-Method": "PUT",
        },
      });
      return response;
    } catch (error) {
      throw this.enhanceError(error, "PUT", endpoint);
    }
  }

  async delete(endpoint, config = {}) {
    try {
      const response = await this.client.delete(endpoint, {
        ...config,
        headers: {
          ...config.headers,
          "X-Chaos-Method": "DELETE",
        },
      });
      return response;
    } catch (error) {
      throw this.enhanceError(error, "DELETE", endpoint);
    }
  }

  // Batch requests for performance testing
  async batchGet(endpoints, concurrency = 10) {
    const results = [];
    const chunks = this.chunkArray(endpoints, concurrency);

    for (const chunk of chunks) {
      const chunkPromises = chunk.map((endpoint) =>
        this.get(endpoint)
          .then((response) => ({ success: true, endpoint, response }))
          .catch((error) => ({ success: false, endpoint, error })),
      );

      const chunkResults = await Promise.all(chunkPromises);
      results.push(...chunkResults);
    }

    return results;
  }

  // Parallel requests with different payloads
  async parallelPost(endpoint, payloads, config = {}) {
    const promises = payloads.map((payload, index) =>
      this.post(endpoint, payload, {
        ...config,
        headers: {
          ...config.headers,
          "X-Batch-Index": index.toString(),
        },
      })
        .then((response) => ({
          success: true,
          index,
          payload,
          response,
        }))
        .catch((error) => ({
          success: false,
          index,
          payload,
          error,
        })),
    );

    return await Promise.all(promises);
  }

  // Request with retry logic
  async getWithRetry(endpoint, maxRetries = 3, backoffMs = 1000, config = {}) {
    let lastError;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const response = await this.get(endpoint, {
          ...config,
          headers: {
            ...config.headers,
            "X-Retry-Attempt": attempt.toString(),
          },
        });

        if (attempt > 1) {
          console.log(
            colors.yellow(`✅ Request succeeded on attempt ${attempt}`),
          );
        }

        return response;
      } catch (error) {
        lastError = error;

        if (attempt === maxRetries) {
          throw error;
        }

        console.log(
          colors.yellow(
            `⚠️  Attempt ${attempt} failed, retrying in ${backoffMs}ms...`,
          ),
        );
        await this.sleep(backoffMs);

        // Exponential backoff
        backoffMs *= 2;
      }
    }

    throw lastError;
  }

  // Request with circuit breaker simulation
  async getWithCircuitBreaker(endpoint, options = {}) {
    const {
      failureThreshold = 5,
      recoveryTimeout = 30000,
      monitorWindow = 60000,
    } = options;

    const circuitKey = `cb_${endpoint}`;

    // Simple in-memory circuit breaker state
    if (!this.circuitBreakers) {
      this.circuitBreakers = new Map();
    }

    let circuit = this.circuitBreakers.get(circuitKey) || {
      state: "closed", // closed, open, half-open
      failures: 0,
      lastFailure: null,
      lastSuccess: null,
    };

    // Check if circuit should be half-open
    if (
      circuit.state === "open" &&
      Date.now() - circuit.lastFailure > recoveryTimeout
    ) {
      circuit.state = "half-open";
      console.log(
        colors.yellow(`🔄 Circuit breaker half-open for ${endpoint}`),
      );
    }

    // Reject if circuit is open
    if (circuit.state === "open") {
      throw new Error(`Circuit breaker is OPEN for ${endpoint}`);
    }

    try {
      const response = await this.get(endpoint, {
        headers: {
          "X-Circuit-State": circuit.state,
        },
      });

      // Success - close circuit if needed
      if (circuit.state === "half-open") {
        circuit.state = "closed";
        circuit.failures = 0;
        console.log(colors.green(`✅ Circuit breaker closed for ${endpoint}`));
      }

      circuit.lastSuccess = Date.now();
      this.circuitBreakers.set(circuitKey, circuit);

      return response;
    } catch (error) {
      circuit.failures++;
      circuit.lastFailure = Date.now();

      // Open circuit if threshold reached
      if (circuit.failures >= failureThreshold) {
        circuit.state = "open";
        console.log(
          colors.red(
            `🔴 Circuit breaker opened for ${endpoint} (${circuit.failures} failures)`,
          ),
        );
      }

      this.circuitBreakers.set(circuitKey, circuit);
      throw error;
    }
  }

  enhanceError(error, method, endpoint) {
    const enhancedError = new Error(`${method} ${endpoint}: ${error.message}`);

    enhancedError.originalError = error;
    enhancedError.method = method;
    enhancedError.endpoint = endpoint;
    enhancedError.response = error.response;
    enhancedError.code = error.code;
    enhancedError.metadata = error.metadata;

    return enhancedError;
  }

  chunkArray(array, chunkSize) {
    const chunks = [];
    for (let i = 0; i < array.length; i += chunkSize) {
      chunks.push(array.slice(i, i + chunkSize));
    }
    return chunks;
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // Get statistics about requests made
  getStats() {
    return {
      totalRequests: this.requestCount,
      baseURL: this.baseURL,
      circuitBreakers: this.circuitBreakers
        ? Array.from(this.circuitBreakers.entries()).map(
            ([endpoint, state]) => ({
              endpoint,
              ...state,
            }),
          )
        : [],
    };
  }

  // Reset statistics
  resetStats() {
    this.requestCount = 0;
    if (this.circuitBreakers) {
      this.circuitBreakers.clear();
    }
  }

  // Health check of the target service
  async healthCheck() {
    try {
      const response = await this.get("/system/health", { timeout: 5000 });
      return {
        healthy: true,
        status: response.status,
        responseTime: response.metadata?.duration || 0,
        data: response.data,
      };
    } catch (error) {
      return {
        healthy: false,
        error: error.message,
        responseTime: error.metadata?.duration || 0,
      };
    }
  }
}

module.exports = HttpClient;
