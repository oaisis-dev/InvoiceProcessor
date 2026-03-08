import { NextResponse } from "next/server";
import { getProspects } from "@/lib/queries/sales";

export const dynamic = "force-dynamic";

export async function GET() {
  const prospects = await getProspects();
  return NextResponse.json({ prospects });
}
