import { AppShell } from "@/components/shell/app-shell";
import { ReviewBoard } from "@/components/review/review-board";
import * as repo from "@/lib/db/repo";
import { requireAuth, scoped } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const session = await requireAuth();
  const summary = await scoped(session, () => repo.getSuggestionSummary());
  return (
    <AppShell user={session ? { email: session.email } : null}>
      <div className="mx-auto w-full max-w-5xl p-6">
        <div className="mb-6">
          <h1 className="text-3xl font-semibold tracking-tight">Review</h1>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Approve what looks right, then apply. Bulk categories get archived,
            Spam goes to Trash — all reversible, nothing happens until you click
            Apply.
          </p>
        </div>
        <ReviewBoard initialSummary={summary} />
      </div>
    </AppShell>
  );
}
