FROM oven/bun:1

WORKDIR /app

# Copy workspace root files
COPY package.json bun.lock* ./
COPY tsconfig.base.json ./

# Copy shared package
COPY packages/shared/package.json packages/shared/
COPY packages/shared/src packages/shared/src/
COPY packages/shared/tsconfig.json packages/shared/

# Copy mcp-server package
COPY apps/mcp-server/package.json apps/mcp-server/
COPY apps/mcp-server/src apps/mcp-server/src/
COPY apps/mcp-server/tsconfig.json apps/mcp-server/

# Install dependencies
RUN bun install --frozen-lockfile

WORKDIR /app/apps/mcp-server

CMD ["bun", "run", "src/index.ts"]
