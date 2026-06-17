import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { runWithTenant } from "./context";
import { deleteSession, getSessionInfo, type SessionInfo } from "./auth";

const COOKIE = "mr_session";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

export async function setSessionCookie(token: string): Promise<void> {
  const c = await cookies();
  c.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const c = await cookies();
  const token = c.get(COOKIE)?.value;
  if (token) await deleteSession(token);
  c.delete(COOKIE);
}

export async function getCurrentSession(): Promise<SessionInfo | null> {
  if (env.AUTH_MODE === "local") return null;
  const c = await cookies();
  const token = c.get(COOKIE)?.value;
  if (!token) return null;
  return getSessionInfo(token);
}

export class UnauthorizedError extends Error {
  constructor() {
    super("unauthorized");
    this.name = "UnauthorizedError";
  }
}

/**
 * Wrap a request handler / server-component fetch so downstream repo calls are
 * tenant-scoped. Local mode = pure passthrough.
 */
export async function withTenant<T>(fn: () => Promise<T>): Promise<T> {
  if (env.AUTH_MODE === "local") return fn();
  const session = await getCurrentSession();
  if (!session) throw new UnauthorizedError();
  return runWithTenant(
    { tenantId: session.tenantId, userId: session.userId, role: "owner" },
    fn,
  );
}

/** Wrap a route handler so the whole handler runs in the tenant context. */
export function withTenantRoute<A extends unknown[]>(
  handler: (...args: A) => Promise<Response>,
): (...args: A) => Promise<Response> {
  return async (...args: A) => {
    try {
      return await withTenant(() => handler(...args));
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        return NextResponse.json({ error: "unauthorized" }, { status: 401 });
      }
      throw e;
    }
  };
}
