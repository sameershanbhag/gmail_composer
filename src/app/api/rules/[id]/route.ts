import { withTenantRoute } from "@/lib/auth/session";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";
import type { NewRule } from "@/lib/db/schema";

export const runtime = "nodejs";

async function PATCHHandler(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = (await req.json()) as Partial<NewRule>;
  const patch: Partial<NewRule> = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.description !== undefined) patch.description = body.description;
  if (body.enabled !== undefined) patch.enabled = body.enabled;
  if (body.status !== undefined) patch.status = body.status;
  if (body.origin !== undefined) patch.origin = body.origin;
  if (body.priority !== undefined) patch.priority = body.priority;
  if (body.requiresApproval !== undefined)
    patch.requiresApproval = body.requiresApproval;
  if (body.conditionsJson !== undefined)
    patch.conditionsJson = body.conditionsJson;
  if (body.actionsJson !== undefined) {
    patch.actionsJson = body.actionsJson;
    const outcome = Array.isArray(body.actionsJson)
      ? (body.actionsJson[0] as { category?: string })
      : undefined;
    if (outcome?.category) {
      const catMap = await repo.getCategoryMap();
      patch.categoryId = catMap.get(outcome.category) ?? null;
    }
  }
  await repo.updateRule(id, patch);
  return NextResponse.json({ ok: true });
}

async function DELETEHandler(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  await repo.deleteRule(id);
  return NextResponse.json({ ok: true });
}

export const PATCH = withTenantRoute(PATCHHandler);
export const DELETE = withTenantRoute(DELETEHandler);
