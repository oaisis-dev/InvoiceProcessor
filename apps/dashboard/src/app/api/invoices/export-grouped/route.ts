import { NextRequest, NextResponse } from "next/server";
import { assertRole, requireAuthContext } from "@/lib/auth/authz";
import { createServerClient } from "@/lib/supabase/server";
import { prepareExportData } from "@/lib/export/prepare-export";
import {
  generateGroupedXlsx,
  type GroupByField,
} from "@/lib/export/generate-grouped-xlsx";

const VALID_GROUP_BY = new Set<string>(["vendor", "category", "date"]);

/**
 * POST /api/invoices/export-grouped
 * Export invoices grouped by vendor/category/date as a ZIP of XLSX files.
 */
export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) return roleError;

  let body: { ids: string[]; groupBy: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!Array.isArray(body.ids) || body.ids.length === 0) {
    return NextResponse.json(
      { error: "ids must be a non-empty array" },
      { status: 400 },
    );
  }

  if (!VALID_GROUP_BY.has(body.groupBy)) {
    return NextResponse.json(
      { error: `groupBy must be one of: ${[...VALID_GROUP_BY].join(", ")}` },
      { status: 400 },
    );
  }

  const supabase = await createServerClient();
  const payload = await prepareExportData(supabase, context, {
    ids: body.ids,
  });

  if (payload.invoices.length === 0) {
    return NextResponse.json(
      { error: "No invoices found" },
      { status: 404 },
    );
  }

  const { zipBuffer, groups } = await generateGroupedXlsx(
    payload,
    body.groupBy as GroupByField,
  );

  const today = new Date().toISOString().slice(0, 10);
  const filename = `invoices-by-${body.groupBy}-${today}.zip`;

  return new NextResponse(new Uint8Array(zipBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Group-Count": String(groups.length),
    },
  });
}
