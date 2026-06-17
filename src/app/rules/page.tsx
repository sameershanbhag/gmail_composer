import { AppShell } from "@/components/shell/app-shell";
import { RulesManager } from "@/components/rules/rules-manager";
import * as repo from "@/lib/db/repo";
import { requireAuth, scoped } from "@/lib/auth/guard";
import type { RuleDefinition, RuleOutcome } from "@/lib/rules/types";

export const dynamic = "force-dynamic";

interface RuleRow {
  id: string;
  name: string;
  description?: string | null;
  enabled: boolean;
  priority: number;
  origin: string;
  conditionsJson: RuleDefinition | null;
  actionsJson: RuleOutcome[] | null;
}

export default async function RulesPage() {
  const session = await requireAuth();
  const { rules, catMap } = await scoped(session, async () => {
    await repo.seedCategories();
    await repo.seedRules();
    const [rules, catMap] = await Promise.all([
      repo.listRules(),
      repo.getCategoryMap(),
    ]);
    return { rules, catMap };
  });
  return (
    <AppShell user={session ? { email: session.email } : null}>
      <div className="mx-auto w-full max-w-3xl p-6">
        <div className="mb-6">
          <h1 className="text-3xl font-semibold tracking-tight">Rules</h1>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Your customization layer. Built-ins cover common use-cases (receipts,
            OTP codes, security alerts, newsletters, promos…) — edit, toggle, or
            add your own.
          </p>
        </div>
        <RulesManager
          initialRules={rules as unknown as RuleRow[]}
          categories={[...catMap.keys()]}
        />
      </div>
    </AppShell>
  );
}
