import { NextRequest } from "next/server";
import { proxyToBackendApi } from "@/lib/api/backend-api";

/**
 * Phase 5c: thin proxy to backend-api's /api/org/sections. List + create.
 * Operators hit this from the Configure Fields panel's "+ Create new section"
 * affordance (Phase 7).
 */

export async function GET() {
  return proxyToBackendApi("/api/org/sections");
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  return proxyToBackendApi("/api/org/sections", { method: "POST", body });
}
