import { AppShell } from "@/components/shell/app-shell";
import { env } from "@/lib/env";
import * as repo from "@/lib/db/repo";
import { Badge } from "@/components/ui/badge";
import { ModelSettings } from "@/components/settings/model-settings";
import { ConnectGmail } from "@/components/settings/connect-gmail";
import { ConnectMailbox } from "@/components/settings/connect-mailbox";
import { ApiKeyHelp } from "@/components/settings/api-key-help";
import { isGoogleOAuthConfigured } from "@/lib/email/google-oauth";
import { requireAuth, scoped } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate font-medium">{value}</span>
    </div>
  );
}

export default async function SettingsPage() {
  const session = await requireAuth();
  const { catMap, conn } = await scoped(session, async () => {
    await repo.seedCategories();
    const catMap = await repo.getCategoryMap();
    const conn = (await repo.listConnections())[0];
    return { catMap, conn };
  });

  return (
    <AppShell user={session ? { email: session.email } : null}>
      <div className="mx-auto w-full max-w-3xl space-y-6 p-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Connection and model configuration (from <code>.env.local</code> for
            now — a UI form lands with the multi-account work).
          </p>
        </div>

        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="text-sm font-medium">Mailbox</h2>
          <Row
            label="Account"
            value={conn?.emailAddress ?? env.GMAIL_IMAP_USER ?? "not configured"}
          />
          <Row
            label="Method"
            value={
              conn?.method === "oauth"
                ? "Gmail API · OAuth"
                : "IMAP + SMTP · App Password"
            }
          />
          <Row label="Safety" value="Suggest-only · never hard-deletes" />
          <ConnectMailbox current={conn?.emailAddress} />
          <ConnectGmail
            method={conn?.method}
            oauthConfigured={isGoogleOAuthConfigured()}
          />
        </section>

        <ModelSettings />

        <ApiKeyHelp />

        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 text-sm font-medium">Categories</h2>
          <div className="flex flex-wrap gap-2">
            {[...catMap.keys()].map((c) => (
              <Badge key={c} variant="secondary">
                {c}
              </Badge>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
