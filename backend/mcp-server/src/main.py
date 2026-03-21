"""Invoice Intelligence MCP Server.

Exposes Supabase data access as MCP tools for any agent to consume.
Uses the shared repository layer from invoice-shared package.
"""

import sys

# Fix double-import when running as `python src/main.py`:
# Tool modules do `from src.main import mcp` which would create a second
# module instance if __main__ isn't also registered as src.main.
if __name__ == "__main__" and "src.main" not in sys.modules:
    sys.modules["src.main"] = sys.modules["__main__"]

import logging

from fastmcp import FastMCP
from shared.db import SupabaseClientManager

from src.config import settings

# Configure logging
logging.basicConfig(
    level=getattr(logging, settings.log_level.upper(), logging.INFO),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger(__name__)

# Shared DB connection
db = SupabaseClientManager(
    url=settings.supabase_url,
    service_role_key=settings.supabase_service_role_key,
)

# Create MCP server
mcp = FastMCP("Invoice Intelligence MCP Server")

# Register tool modules — each module adds tools to the mcp instance
from src.tools import (  # noqa: E402
    duplicate_tools,  # noqa: F401
    email_tools,  # noqa: F401
    invoice_tools,  # noqa: F401
    job_tools,  # noqa: F401
    learning_tools,  # noqa: F401
    line_item_tools,  # noqa: F401
    progress_tools,  # noqa: F401
    vendor_tools,  # noqa: F401
)

logger.info("Invoice MCP server initialized")

if __name__ == "__main__":
    import os

    mcp.run(
        transport="streamable-http",
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 8080)),
    )
