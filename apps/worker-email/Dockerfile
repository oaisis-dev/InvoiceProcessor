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

# Now copy the actual worker source
COPY apps/worker-email/ ./apps/worker-email/

# Cron job — single pass then exit. Cloud Run Job's `command` override pins this in TF too.
CMD ["bun", "run", "apps/worker-email/src/index.ts", "--once"]
