import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import { bootstrapConnectionFromEnv } from "@/lib/email/adapter";
import * as repo from "@/lib/db/repo";
import { jobs } from "@/lib/jobs";
import { EXTRACTION_KINDS, type ExtractionKind } from "@/lib/classify/extract";

export const runtime = "nodejs";
export const maxDuration = 300;

async function GETHandler(req: Request) {
  const url = new URL(req.url);
  const kind = (url.searchParams.get("kind") ?? "receipt") as ExtractionKind;
  const rows = await repo.getExtractions(kind);
  return NextResponse.json({ rows });
}

async function POSTHandler(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    kind?: ExtractionKind;
    limit?: number;
  };
  const kind = body.kind ?? "receipt";
  if (!EXTRACTION_KINDS[kind]) {
    return NextResponse.json({ error: "invalid kind" }, { status: 400 });
  }
  const limit = Math.min(Math.max(Number(body.limit ?? 30), 1), 200);
  const conn =
    (await bootstrapConnectionFromEnv()) ?? (await repo.listConnections())[0];
  if (!conn) {
    return NextResponse.json({ error: "No mailbox connected." }, { status: 400 });
  }
  const run = await repo.createRun({
    type: "extract",
    connectionId: conn.id,
    status: "queued",
    total: 0,
  });
  await jobs.startExtract(run.id, { connectionId: conn.id, kind, limit });
  return NextResponse.json({ runId: run.id });
}

export const GET = withTenantRoute(GETHandler);
export const POST = withTenantRoute(POSTHandler);
