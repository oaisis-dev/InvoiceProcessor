FROM oven/bun:1 AS base
WORKDIR /app

# Workspace manifests — bun needs ALL workspace package.json files (per root
# package.json "workspaces": ["packages/*", "apps/*"]) to satisfy
# --frozen-lockfile, even for apps we don't actually run here.
COPY package.json bun.lock turbo.json ./
COPY packages/ ./packages/
COPY apps/admin/package.json ./apps/admin/
COPY apps/api/package.json ./apps/api/
COPY apps/dashboard/package.json ./apps/dashboard/
COPY apps/dispatcher/package.json ./apps/dispatcher/
COPY apps/mcp-server/package.json ./apps/mcp-server/
COPY apps/worker-email/package.json ./apps/worker-email/
COPY apps/worker-invoice/package.json ./apps/worker-invoice/

# Install deps against full workspace graph
RUN bun install --frozen-lockfile

# Now copy the actual worker source
COPY apps/worker-invoice/ ./apps/worker-invoice/

# Expose port
EXPOSE 8080

# Start the service
CMD ["bun", "run", "apps/worker-invoice/src/index.ts"]
