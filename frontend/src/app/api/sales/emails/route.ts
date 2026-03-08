import { NextResponse } from "next/server";
import { getProspects } from "@/lib/queries/sales";

export const dynamic = "force-dynamic";

export async function GET() {
  const prospects = await getProspects();
  // Only return prospects that have drafted emails
  const emails = prospects
    .filter((p) => p.draft_body)
    .map((p) => ({
      id: p.id,
      company: p.company,
      contact: p.contact,
      title: p.title,
      track: p.track,
      icp_score: p.icp_score,
      status: p.status,
      subject: p.draft_subject ?? "",
      body: p.draft_body ?? "",
      drafted_at: p.drafted_at ?? "",
      queued_at: p.queued_at ?? "",
    }));

  return NextResponse.json({ emails });
}
