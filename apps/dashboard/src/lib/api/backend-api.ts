/**
 * Proxy helper for forwarding BFF requests to the backend-api service.
 *
 * Uses lightweight auth: Clerk session check + admin client for org context.
 * Avoids the slow createServerClient() → Clerk getToken() round-trip.
 */

import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createAdminClient } from "@/lib/supabase/admin";

const BACKEND_API_URL =
  process.env.BACKEND_API_URL ?? "http://localhost:8001";

/**
 * Forward a request to backend-api with the Clerk session token.
 * Returns a NextResponse that can be returned directly from a route handler.
 */
export async function proxyToBackendApi(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    searchParams?: URLSearchParams;
  } = {}
): Promise<NextResponse> {
  // Single auth() call — gets both userId and getToken in one shot
  const { userId, getToken } = await auth();
  if (!userId) {
    return NextResponse.json(
      { error: { message: "Not authenticated" } },
      { status: 401 }
    );
  }

  // Resolve org context via admin client (no Clerk token exchange needed)
  const supabase = createAdminClient();
  const [tokenResult, userResult] = await Promise.all([
    getToken(),
    supabase
      .from("users")
      .select("id, org_id, role")
      .or(`external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`)
      .maybeSingle(),
  ]);

  const token = tokenResult;
  const user = userResult.data;

  if (!token) {
    return NextResponse.json(
      { error: { message: "Not authenticated" } },
      { status: 401 }
    );
  }

  if (!user) {
    return NextResponse.json(
      { error: { message: "User not found" } },
      { status: 403 }
    );
  }

  let url = `${BACKEND_API_URL}${path}`;
  if (options.searchParams?.toString()) {
    url += `?${options.searchParams.toString()}`;
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "X-Org-Id": user.org_id as string,
    "X-User-Id": user.id as string,
    "X-User-Role": (user.role as string) ?? "staff",
  };

  const fetchOptions: RequestInit = {
    method: options.method ?? "GET",
    headers,
  };

  if (options.body !== undefined) {
    fetchOptions.body = JSON.stringify(options.body);
  }

  try {
    const res = await fetch(url, fetchOptions);
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      const text = await res.text();
      console.error(`Backend API non-JSON response [${path}] ${res.status}: ${text.slice(0, 200)}`);
      return NextResponse.json(
        { error: { message: `Backend API error: ${res.status}` } },
        { status: res.ok ? 502 : res.status }
      );
    }
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (error) {
    console.error(`Backend API proxy error [${path}]:`, error);
    return NextResponse.json(
      { error: { message: "Backend API unavailable" } },
      { status: 502 }
    );
  }
}
