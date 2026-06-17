import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Request/job-scoped tenant context. `repo.ts` reads `getTenantId()` so queries
 * scope to the current tenant without threading a parameter.
 *
 * - AUTH_MODE=local  → always 'local' (single-user; works without a context).
 * - AUTH_MODE=auth   → context is set by withTenant() from the session; a
 *                      missing context throws (forces routes to wrap).
 */
export const LOCAL_TENANT = "local";

export interface TenantCtx {
  tenantId: string;
  userId?: string;
  role?: "owner" | "admin" | "member";
}

const als = new AsyncLocalStorage<TenantCtx>();

export function getTenantId(): string {
  const ctx = als.getStore();
  if (ctx) return ctx.tenantId;
  // Raw process.env (no env-module import) so this module stays dependency-free
  // and is safe to pull into the Drizzle schema's default-value function.
  const mode = process.env.AUTH_MODE;
  if (mode !== "auth" && mode !== "clerk") return LOCAL_TENANT;
  throw new Error(
    "No tenant context — the entry point must be wrapped in withTenant().",
  );
}

export function getTenantCtx(): TenantCtx | undefined {
  return als.getStore();
}

export function runWithTenant<T>(
  ctx: TenantCtx,
  fn: () => Promise<T>,
): Promise<T> {
  return als.run(ctx, fn);
}
