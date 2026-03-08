import { NextResponse } from "next/server";
import { getSalesOverview } from "@/lib/queries/sales";

export const dynamic = "force-dynamic";

export async function GET() {
  const overview = await getSalesOverview();
  return NextResponse.json(overview);
}
