import { NextRequest, NextResponse } from "next/server";
import { proxyToBackendApi } from "@/lib/api/backend-api";

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "Invalid JSON body." } },
      { status: 400 }
    );
  }

  return proxyToBackendApi("/api/org/notifications/mark-read", {
    method: "POST",
    body,
  });
}
