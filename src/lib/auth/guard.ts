import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { getCurrentSession } from "./session";
import { runWithTenant } from "./context";
import type { SessionInfo } from "./auth";

/**
 * Gate an app page. Local mode → no-op (returns null). Auth mode → redirects to
 * /sign-in when there's no session, otherwise returns the session so the shell
 * can show the account menu and downstream repo calls run scoped.
 */
export async function requireAuth(): Promise<SessionInfo | null> {
  if (env.AUTH_MODE === "local") return null;
  const session = await getCurrentSession();
  if (!session) redirect("/sign-in");
  return session;
}

/** Run a server-component's repo fetches inside the tenant context. */
export function scoped<T>(
  session: SessionInfo | null,
  fn: () => Promise<T>,
): Promise<T> {
  return session
    ? runWithTenant(
        { tenantId: session.tenantId, userId: session.userId, role: "owner" },
        fn,
      )
    : fn();
}
