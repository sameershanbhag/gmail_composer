import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";

async function GETHandler(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const run = await repo.getRun(id);
  if (!run) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(run);
}

export const GET = withTenantRoute(GETHandler);
