FROM node:18-alpine

# Install curl for health checks
RUN apk add --no-cache curl dumb-init

# Create app directory
WORKDIR /app

# Create non-root user
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 chaos

# Copy package files first (for better caching)
COPY package.json ./

# Install dependencies using npm install (not npm ci for flexibility)
RUN npm install --only=production && npm cache clean --force

# Copy application code
COPY index.js ./

# Change ownership to non-root user
RUN chown -R chaos:nodejs /app

# Switch to non-root user
USER chaos

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD curl -f http://localhost:3000/health || exit 1

# Use dumb-init to handle signals properly
ENTRYPOINT ["dumb-init", "--"]
CMD ["npm", "start"]