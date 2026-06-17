import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";
import type { Suggestion } from "@/lib/db/schema";

export const runtime = "nodejs";

type SugStatus = Suggestion["status"];
const VALID: SugStatus[] = [
  "pending",
  "approved",
  "rejected",
  "applied",
  "failed",
];

async function POSTHandler(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    ids?: string[];
    category?: string;
    fromStatus?: SugStatus;
    toStatus?: SugStatus;
  };
  if (!body.toStatus || !VALID.includes(body.toStatus)) {
    return NextResponse.json({ error: "invalid toStatus" }, { status: 400 });
  }
  await repo.bulkSetStatus({
    ids: body.ids,
    category: body.category,
    fromStatus: body.fromStatus,
    toStatus: body.toStatus,
  });
  return NextResponse.json({ ok: true, summary: await repo.getSuggestionSummary() });
}

export const POST = withTenantRoute(POSTHandler);
