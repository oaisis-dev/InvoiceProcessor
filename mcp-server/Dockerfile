FROM python:3.12-slim

WORKDIR /app

# Install shared package first (changes less frequently)
COPY shared/ shared/
RUN pip install --no-cache-dir ./shared

# Install MCP server dependencies (copy full package for hatchling build)
COPY mcp-server/ mcp-server/
RUN pip install --no-cache-dir ./mcp-server

# Copy MCP server source to runtime location
COPY mcp-server/src/ src/

ENV PYTHONPATH=/app
ENV PORT=8080

EXPOSE 8080

CMD ["python", "src/main.py"]
