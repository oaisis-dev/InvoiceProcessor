# syntax=docker/dockerfile:1
FROM oven/bun:1 AS base
WORKDIR /app

# Copy workspace manifests — bun needs ALL workspace package.json files
# to satisfy --frozen-lockfile (lockfile records the full workspace graph).
COPY package.json bun.lock turbo.json ./
COPY packages/ ./packages/
COPY --parents apps/*/package.json ./

# Install deps against full workspace graph
RUN bun install --frozen-lockfile

# Now copy the actual app source
COPY apps/api/ ./apps/api/

# Expose port
EXPOSE 8080

# Start the service
ENV TZ=UTC
ENV PORT=8080
CMD ["bun", "run", "apps/api/src/index.ts"]
