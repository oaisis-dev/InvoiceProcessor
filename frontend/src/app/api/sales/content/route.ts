import { NextResponse } from "next/server";
import { getContentDrafts } from "@/lib/queries/sales";

export const dynamic = "force-dynamic";

export async function GET() {
  const drafts = await getContentDrafts();
  return NextResponse.json({ drafts });
}
