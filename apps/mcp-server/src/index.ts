/**
 * Invoice Intelligence MCP Server.
 *
 * Exposes Supabase data access as MCP tools for any agent to consume.
 * Uses the shared repository layer from @invoiceprocessor/shared.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SupabaseClientManager } from "@invoiceprocessor/shared";

import { registerInvoiceTools } from "./tools/invoice-tools.js";
import { registerLineItemTools } from "./tools/line-item-tools.js";
import { registerJobTools } from "./tools/job-tools.js";
import { registerDuplicateTools } from "./tools/duplicate-tools.js";
import { registerEmailTools } from "./tools/email-tools.js";
import { registerLearningTools } from "./tools/learning-tools.js";
import { registerProgressTools } from "./tools/progress-tools.js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !supabaseSecretKey) {
  throw new Error(
    "Missing required environment variables: SUPABASE_URL and SUPABASE_SECRET_KEY",
  );
}

const db = new SupabaseClientManager(supabaseUrl, supabaseSecretKey);

const server = new McpServer({
  name: "invoiceprocessor",
  version: "1.0.0",
});

// Register all tool modules
registerInvoiceTools(server, db);
registerLineItemTools(server, db);
registerJobTools(server, db);
registerDuplicateTools(server, db);
registerEmailTools(server, db);
registerLearningTools(server, db);
registerProgressTools(server, db);

// Start the server
const transport = new StdioServerTransport();
await server.connect(transport);
