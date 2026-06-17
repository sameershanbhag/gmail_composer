import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import { bootstrapConnectionFromEnv } from "@/lib/email/adapter";
import * as repo from "@/lib/db/repo";
import { jobs } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 300;

async function POSTHandler(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { limit?: number };
  const limit = Math.min(Math.max(Number(body.limit ?? 500), 1), 20000);

  const conn =
    (await bootstrapConnectionFromEnv()) ?? (await repo.listConnections())[0];
  if (!conn) {
    return NextResponse.json(
      {
        error:
          "No mailbox connected. Set GMAIL_IMAP_USER and GMAIL_APP_PASSWORD in .env.local, or connect Gmail from Settings.",
      },
      { status: 400 },
    );
  }

  await repo.seedCategories();
  await repo.seedRules();
  const run = await repo.createRun({
    type: "classify",
    connectionId: conn.id,
    status: "queued",
    total: 0,
  });

  // Enqueue via the job seam (local = in-process; SaaS = Vercel Workflow).
  await jobs.startScan(run.id, { connectionId: conn.id, limit });

  return NextResponse.json({ runId: run.id, connectionId: conn.id, limit });
}

export const POST = withTenantRoute(POSTHandler);
