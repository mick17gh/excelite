import { NextRequest, NextResponse } from "next/server";
import { authenticateHub, reportJobResult } from "@/lib/print-hub/queue";

export const dynamic = "force-dynamic";

// POST /api/print-hub/jobs/:id - hub reports { ok, error? } for a claimed job
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const hub = await authenticateHub(request.headers.get("authorization"));
  if (!hub) return NextResponse.json({ error: "Invalid or revoked print hub token" }, { status: 401 });

  const { id } = await params;
  let body: { ok?: unknown; error?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (typeof body.ok !== "boolean") {
    return NextResponse.json({ error: "ok must be a boolean" }, { status: 400 });
  }

  const result = await reportJobResult(hub, id, {
    ok: body.ok,
    error: typeof body.error === "string" ? body.error : null,
  });
  if (!result) return NextResponse.json({ error: "Job not found or not claimed by this hub" }, { status: 404 });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
