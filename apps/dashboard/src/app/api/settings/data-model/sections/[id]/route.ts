import { NextRequest } from "next/server";
import { proxyToBackendApi } from "@/lib/api/backend-api";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await request.json();
  return proxyToBackendApi(`/api/org/sections/${id}`, {
    method: "PUT",
    body,
  });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return proxyToBackendApi(`/api/org/sections/${id}`, { method: "DELETE" });
}
