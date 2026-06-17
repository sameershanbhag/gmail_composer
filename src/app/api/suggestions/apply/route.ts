import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import { bootstrapConnectionFromEnv } from "@/lib/email/adapter";
import * as repo from "@/lib/db/repo";
import { jobs } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 300;

async function POSTHandler(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { category?: string };

  const conn =
    (await bootstrapConnectionFromEnv()) ?? (await repo.listConnections())[0];
  if (!conn) {
    return NextResponse.json({ error: "No mailbox connected." }, { status: 400 });
  }

  const run = await repo.createRun({
    type: "apply",
    connectionId: conn.id,
    status: "queued",
    total: 0,
  });
  await jobs.startApply(run.id, {
    connectionId: conn.id,
    category: body.category,
  });

  return NextResponse.json({ runId: run.id });
}

export const POST = withTenantRoute(POSTHandler);
