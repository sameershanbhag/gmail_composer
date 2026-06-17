import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";

async function POSTHandler(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { minCount?: number };
  const minCount = Math.max(Number(body.minCount ?? 5), 2);
  await repo.seedCategories();
  const proposals = await repo.proposeRules(minCount);
  return NextResponse.json({ proposals });
}

export const POST = withTenantRoute(POSTHandler);
