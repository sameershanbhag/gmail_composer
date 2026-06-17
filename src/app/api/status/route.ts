import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import * as repo from "@/lib/db/repo";
import {
  getModelConfig,
  resolveModelProvider,
} from "@/lib/classify/provider-config";

export const runtime = "nodejs";

async function GETHandler() {
  const connections = await repo.listConnections();
  const cfg = await getModelConfig();
  const provider = await resolveModelProvider();
  const health = await provider.healthCheck();
  const latestRun = await repo.getLatestRun();

  return NextResponse.json({
    connection: connections[0]?.emailAddress ?? env.GMAIL_IMAP_USER ?? null,
    connectionConfigured: Boolean(env.GMAIL_IMAP_USER && env.GMAIL_APP_PASSWORD),
    model: { id: cfg.model, baseURL: cfg.baseURL, kind: cfg.kind, ...health },
    latestRun: latestRun ?? null,
  });
}

export const GET = withTenantRoute(GETHandler);
