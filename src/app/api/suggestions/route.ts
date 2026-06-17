import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";

async function GETHandler() {
  const summary = await repo.getSuggestionSummary();
  return NextResponse.json({ summary });
}

export const GET = withTenantRoute(GETHandler);
