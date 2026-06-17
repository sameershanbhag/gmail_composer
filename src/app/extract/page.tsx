import { AppShell } from "@/components/shell/app-shell";
import { ExtractPanel } from "@/components/extract/extract-panel";
import { EXTRACTION_LIST } from "@/lib/classify/extract";
import { requireAuth } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";

export default async function ExtractPage() {
  const session = await requireAuth();
  const kinds = EXTRACTION_LIST.map((k) => ({
    kind: k.kind,
    label: k.label,
    description: k.description,
    fields: k.fields,
  }));
  return (
    <AppShell user={session ? { email: session.email } : null}>
      <div className="mx-auto w-full max-w-5xl p-6">
        <div className="mb-6">
          <h1 className="text-3xl font-semibold tracking-tight">Extract</h1>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Pull structured data out of your mail — OTP codes, receipts,
            shipments, and bills — into tidy tables.
          </p>
        </div>
        <ExtractPanel kinds={kinds} />
      </div>
    </AppShell>
  );
}
