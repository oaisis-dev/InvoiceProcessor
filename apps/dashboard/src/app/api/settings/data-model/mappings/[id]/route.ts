import { NextRequest } from "next/server";
import { proxyToBackendApi } from "@/lib/api/backend-api";

/**
 * Data-model cleanup Phase 5 — per-mapping PUT/DELETE proxy.
 * Backend routes already exist at apps/api/src/routes/term-mappings.ts.
 */

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await request.json();
  return proxyToBackendApi(`/api/org/mappings/${id}`, { method: "PUT", body });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return proxyToBackendApi(`/api/org/mappings/${id}`, { method: "DELETE" });
}
