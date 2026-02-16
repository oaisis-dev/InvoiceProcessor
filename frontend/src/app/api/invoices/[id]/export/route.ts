import { auth } from "@clerk/nextjs/server";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  parseOrgSettings,
  resolveExportDestination,
} from "@/lib/settings/export-routing";
import { NextRequest, NextResponse } from "next/server";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json(
      { error: { message: "Unauthorized" } },
      { status: 401 }
    );
  }

  const { id } = await params;
  const supabase = await createServerClient();

  // ---------- Look up internal user -----------
  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id, org_id")
    .eq("external_id", userId)
    .single();

  if (userError || !user) {
    return NextResponse.json(
      { error: { message: "User not found in database" } },
      { status: 403 }
    );
  }

  // ---------- Fetch invoice + line items (RLS scoped) -----------
  const { data: invoice, error: fetchError } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", id)
    .single();

  if (fetchError || !invoice) {
    return NextResponse.json(
      { error: { message: "Invoice not found" } },
      { status: 404 }
    );
  }

  const isReExport = invoice.status === "exported";
  const canExport = invoice.status === "approved" || isReExport;

  if (!canExport) {
    return NextResponse.json(
      {
        error: {
          message: `Invoice must be approved or exported before export. Current status: "${invoice.status}"`,
        },
      },
      { status: 400 }
    );
  }

  const { data: organization, error: organizationError } = await supabase
    .from("organizations")
    .select("settings")
    .eq("id", invoice.org_id)
    .single();

  if (organizationError || !organization) {
    return NextResponse.json(
      {
        error: {
          message: `Failed to load organization export settings: ${organizationError?.message ?? "organization not found"}`,
        },
      },
      { status: 500 }
    );
  }

  const parsedSettings = parseOrgSettings(
    (organization.settings ?? {}) as Record<string, unknown>
  );
  const destinationResolution = resolveExportDestination(
    parsedSettings.export_routing,
    invoice.location_id
  );
  if (!destinationResolution.destination) {
    return NextResponse.json(
      {
        error: {
          message:
            "Export destination is not configured. Update Settings > Export Routing.",
        },
      },
      { status: 422 }
    );
  }

  const { data: lineItems, error: lineItemsError } = await supabase
    .from("invoice_line_items")
    .select("*")
    .eq("invoice_id", id)
    .order("sort_order", { ascending: true });

  if (lineItemsError) {
    return NextResponse.json(
      {
        error: {
          message: `Failed to fetch line items: ${lineItemsError.message}`,
        },
      },
      { status: 500 }
    );
  }

  // ---------- Update status to exported -----------
  const now = new Date().toISOString();
  const metadata =
    invoice.metadata && typeof invoice.metadata === "object"
      ? { ...(invoice.metadata as Record<string, unknown>) }
      : {};
  metadata.export = {
    destination: destinationResolution.destination,
    destination_source: destinationResolution.source,
    exported_at: now,
  };

  const { error: updateError } = await supabase
    .from("invoices")
    .update({
      status: "exported",
      exported_at: now,
      metadata,
    })
    .eq("id", id);

  if (updateError) {
    return NextResponse.json(
      {
        error: {
          message: `Failed to update export status: ${updateError.message}`,
        },
      },
      { status: 500 }
    );
  }

  // ---------- Audit log -----------
  const adminSupabase = createAdminClient();
  await adminSupabase.from("audit_logs").insert({
    org_id: user.org_id,
    user_id: user.id,
    action: "exported",
    resource_type: "invoice",
    resource_id: id,
    changes: {
      exported_at: now,
      previous_status: invoice.status,
      re_export: isReExport,
      destination: destinationResolution.destination,
      destination_source: destinationResolution.source,
    },
  });

  // ---------- Return export data (JSON for now; FastAPI Excel integration is future) -----------
  return NextResponse.json({
    invoice: {
      id: invoice.id,
      vendor_name: invoice.vendor_name,
      invoice_number: invoice.invoice_number,
      invoice_date: invoice.invoice_date,
      total_amount: invoice.total_amount,
      status: "exported",
      exported_at: now,
      metadata,
    },
    destination: destinationResolution.destination,
    destination_source: destinationResolution.source,
    line_items: lineItems ?? [],
  });
}
