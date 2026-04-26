/**
 * GET /api/excel-exports/[id] — Download a saved Excel file from storage.
 * DELETE /api/excel-exports/[id] — Delete a saved Excel file.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { downloadFile, deleteFile } from "@/lib/storage/supabase-storage";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const { id } = await params;

  const { data, error } = await context.supabase
    .from("excel_exports")
    .select("filename, stored_path")
    .eq("id", id)
    .eq("org_id", context.orgId)
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: { message: "Export not found" } },
      { status: 404 },
    );
  }

  try {
    const buffer = await downloadFile(data.stored_path);
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${data.filename}"`,
      },
    });
  } catch {
    return NextResponse.json(
      { error: { message: "Failed to download file" } },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const { id } = await params;

  const { data, error } = await context.supabase
    .from("excel_exports")
    .select("stored_path")
    .eq("id", id)
    .eq("org_id", context.orgId)
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: { message: "Export not found" } },
      { status: 404 },
    );
  }

  try {
    await deleteFile(data.stored_path);
  } catch {
    // File may already be deleted from storage — proceed with DB cleanup
  }

  await context.supabase.from("excel_exports").delete().eq("id", id);

  return NextResponse.json({ success: true });
}
