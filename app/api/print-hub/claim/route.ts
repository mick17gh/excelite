import { NextRequest, NextResponse } from "next/server";
import { authenticateHub, claimJobsForHub } from "@/lib/print-hub/queue";

export const dynamic = "force-dynamic";

// POST /api/print-hub/claim - branch print hub fetches waiting jobs (Bearer hub token)
export async function POST(request: NextRequest) {
  const hub = await authenticateHub(request.headers.get("authorization"));
  if (!hub) return NextResponse.json({ error: "Invalid or revoked print hub token" }, { status: 401 });

  let body: { version?: unknown; max?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const { jobs, pollMs } = await claimJobsForHub(hub, {
    version: typeof body.version === "string" ? body.version : null,
    max: typeof body.max === "number" ? body.max : undefined,
  });

  return NextResponse.json(
    { hub: { id: hub.id, name: hub.name, branchName: hub.branchName }, jobs, pollMs },
    { headers: { "Cache-Control": "no-store" } },
  );
}
