import { NextRequest, NextResponse } from "next/server";
import { hubReport } from "@/lib/print-hub/hub-api";
import { PRINT_HUB_NOT_CONFIGURED, isPrintHubQueueConfigured } from "@/lib/print-hub/redis";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

// POST /api/print-hub/jobs/:id - hub reports { ok, error? } for a claimed job
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isPrintHubQueueConfigured()) {
    return NextResponse.json({ error: PRINT_HUB_NOT_CONFIGURED }, { status: 503, headers: NO_STORE });
  }

  const { id } = await params;
  let body: { ok?: unknown; error?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400, headers: NO_STORE });
  }
  if (typeof body.ok !== "boolean") {
    return NextResponse.json({ error: "ok must be a boolean" }, { status: 400, headers: NO_STORE });
  }

  const result = await hubReport(request.headers.get("authorization"), id, {
    ok: body.ok,
    error: typeof body.error === "string" ? body.error : null,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status, headers: NO_STORE });
  return NextResponse.json({ status: result.status }, { headers: NO_STORE });
}
