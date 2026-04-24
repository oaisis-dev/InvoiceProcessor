import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { requireAuthContext } from "@/lib/auth/authz";

const BACKEND_API_URL =
  process.env.BACKEND_API_URL ?? "http://localhost:8001";

/**
 * GET /api/invoices/[id]/field-mapping
 *
 * Composite BFF route that fetches all org config data needed for the
 * Field Mapping panel in a single round-trip. Proxies four parallel calls
 * to the backend-api and aggregates results.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: _invoiceId } = await params;

  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const { getToken } = await auth();
  const token = await getToken();
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "X-Org-Id": context.orgId,
    "X-User-Id": context.appUserId,
    "X-User-Role": context.role,
  };

  async function fetchBackend(path: string) {
    const res = await fetch(`${BACKEND_API_URL}${path}`, { headers });
    if (!res.ok) return [];
    return res.json();
  }

  const [
    orgFields,
    systemFields,
    orgMappings,
    orgSections,
    normalizationSettings,
    termRecommendations,
    systemDefaults,
    formatOptions,
  ] = await Promise.all([
    fetchBackend("/api/org/fields"),
    // Phase 0b follow-up — Configure Fields panel needs the system-seeded
    // canonical fields alongside org-created ones so sections render as
    // "Header: vendor_name, invoice_number, …" not just the org's custom
    // additions. Endpoint is a read-only catalog on the org router.
    fetchBackend("/api/org/fields/system"),
    fetchBackend("/api/org/mappings"),
    fetchBackend("/api/org/sections"),
    fetchBackend("/api/org/normalization-settings"),
    fetchBackend("/api/org/recommendations/terms"),
    fetchBackend("/api/org/normalization-settings/system-defaults"),
    fetchBackend("/api/format-options/grouped"),
  ]);

  return NextResponse.json({
    org_fields: orgFields,
    system_fields: systemFields,
    org_mappings: orgMappings,
    org_sections: orgSections,
    normalization_settings: normalizationSettings,
    system_defaults: systemDefaults,
    format_options: formatOptions,
    parse_failure_recommendations: Array.isArray(termRecommendations)
      ? termRecommendations.filter(
          (r: { recommendation_type?: string }) =>
            r.recommendation_type === "parse_failure"
        )
      : [],
  });
}
