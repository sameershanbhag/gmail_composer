import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";

async function GETHandler(req: Request) {
  const url = new URL(req.url);
  const category = url.searchParams.get("category") ?? undefined;
  const important =
    url.searchParams.get("important") === "1" ||
    url.searchParams.get("important") === "true";
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 500);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const rows = await repo.listSuggestions({
    category,
    important: important || undefined,
    status: ["pending", "approved"],
    limit,
    offset,
  });
  return NextResponse.json({ rows });
}

export const GET = withTenantRoute(GETHandler);
