import { AppShell } from "@/components/shell/app-shell";
import { ScanPanel } from "@/components/scan/scan-panel";
import { requireAuth } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await requireAuth();
  return (
    <AppShell user={session ? { email: session.email } : null}>
      <div className="mx-auto w-full max-w-3xl p-6">
        <div className="mb-6">
          <h1 className="text-3xl font-semibold tracking-tight">
            Organize your inbox
          </h1>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Local-first and suggest-only. Mail is classified on your machine;
            nothing is moved or deleted until you approve it.
          </p>
        </div>
        <ScanPanel />
      </div>
    </AppShell>
  );
}
