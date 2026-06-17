import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";
import type { NewRule } from "@/lib/db/schema";

export const runtime = "nodejs";

async function GETHandler() {
  await repo.seedCategories();
  await repo.seedRules();
  const [rules, categories] = await Promise.all([
    repo.listRules(),
    repo.getCategoryMap(),
  ]);
  return NextResponse.json({
    rules,
    categories: [...categories.keys()],
  });
}

async function POSTHandler(req: Request) {
  const body = (await req.json()) as Partial<NewRule>;
  if (!body.name) {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }
  const catMap = await repo.getCategoryMap();
  const outcome = Array.isArray(body.actionsJson)
    ? (body.actionsJson[0] as { category?: string })
    : undefined;
  const rule = await repo.createRule({
    name: body.name,
    description: body.description,
    type: "deterministic",
    theme: body.theme ?? "custom",
    origin: "user",
    status: "active",
    enabled: body.enabled ?? true,
    priority: body.priority ?? 100,
    requiresApproval: body.requiresApproval ?? true,
    conditionsJson: body.conditionsJson,
    actionsJson: body.actionsJson,
    categoryId: outcome?.category ? (catMap.get(outcome.category) ?? null) : null,
  });
  return NextResponse.json({ rule });
}

export const GET = withTenantRoute(GETHandler);
export const POST = withTenantRoute(POSTHandler);
