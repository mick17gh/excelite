import { NextRequest, NextResponse } from "next/server";
import { hubClaim } from "@/lib/print-hub/hub-api";
import { PRINT_HUB_NOT_CONFIGURED, isPrintHubQueueConfigured } from "@/lib/print-hub/redis";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

// POST /api/print-hub/claim - branch print hub fetches waiting jobs (Bearer hub token).
// Served from Redis so idle hubs never wake Postgres.
export async function POST(request: NextRequest) {
  if (!isPrintHubQueueConfigured()) {
    return NextResponse.json({ error: PRINT_HUB_NOT_CONFIGURED }, { status: 503, headers: NO_STORE });
  }

  let body: { version?: unknown; max?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const result = await hubClaim(request.headers.get("authorization"), body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status, headers: NO_STORE });
  return NextResponse.json(
    { hub: result.hub, jobs: result.jobs, pollMs: result.pollMs },
    { headers: NO_STORE },
  );
}
