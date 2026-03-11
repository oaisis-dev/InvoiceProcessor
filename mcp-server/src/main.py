"""Invoice Intelligence MCP Server.

Exposes Supabase data access as MCP tools for any agent to consume.
Uses the shared repository layer from invoice-shared package.
"""

import logging

from fastmcp import FastMCP

from src.config import settings
from shared.db import SupabaseClientManager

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
mcp = FastMCP(
    "Invoice Intelligence MCP Server",
    description="Data access tools for invoice processing agents",
)

# Register tool modules — each module adds tools to the mcp instance
from src.tools import invoice_tools  # noqa: E402, F401
from src.tools import line_item_tools  # noqa: E402, F401
from src.tools import progress_tools  # noqa: E402, F401
from src.tools import duplicate_tools  # noqa: E402, F401
from src.tools import vendor_tools  # noqa: E402, F401
from src.tools import learning_tools  # noqa: E402, F401
from src.tools import job_tools  # noqa: E402, F401
from src.tools import email_tools  # noqa: E402, F401

logger.info("Invoice MCP server initialized with %d tools", len(mcp._tool_manager._tools))

if __name__ == "__main__":
    import os

    mcp.run(
        transport="streamable-http",
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 8080)),
    )
