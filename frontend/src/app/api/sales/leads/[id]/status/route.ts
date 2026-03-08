import { NextRequest, NextResponse } from "next/server";
import { readFile, writeFile } from "fs/promises";

export const dynamic = "force-dynamic";

const OUTBOUND_STATE =
  "/Users/oaisis-admin/sandman-workspace/data/outbound_prospecting/outbound_state.json";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  let body: { status: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body.status) {
    return NextResponse.json(
      { error: "status is required" },
      { status: 400 }
    );
  }

  try {
    const raw = await readFile(OUTBOUND_STATE, "utf-8");
    const data = JSON.parse(raw);

    if (!data.prospects?.[id]) {
      return NextResponse.json(
        { error: "Prospect not found" },
        { status: 404 }
      );
    }

    data.prospects[id].status = body.status;

    if (body.status === "approved") {
      data.prospects[id].approved_at = new Date().toISOString();
    }
    if (body.status === "sent") {
      data.prospects[id].sent_at = new Date().toISOString();
    }

    await writeFile(OUTBOUND_STATE, JSON.stringify(data, null, 2), "utf-8");

    return NextResponse.json({ success: true, prospect: data.prospects[id] });
  } catch (err) {
    return NextResponse.json(
      {
        error: `Failed to update: ${err instanceof Error ? err.message : String(err)}`,
      },
      { status: 500 }
    );
  }
}
