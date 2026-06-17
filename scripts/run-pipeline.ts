/**
 * End-to-end proof: fetch unread metadata from the real inbox, classify with the
 * local model, print a category breakdown. No DB / no UI — just the pipeline.
 *
 *   set -a; . ./.env.local; set +a
 *   npx tsx scripts/run-pipeline.ts [N]
 */
import { ImapSmtpProvider } from "@/lib/email/imap-adapter";
import type { EmailMessage } from "@/lib/email/types";
import {
  classifyInbox,
  type ClassificationOutcome,
} from "@/lib/classify/classifier";
import { LocalModelProvider } from "@/lib/classify/model";

const N = Number(process.argv[2] ?? 200);

async function main() {
  const provider = new ImapSmtpProvider({
    user: process.env.GMAIL_IMAP_USER!,
    pass: process.env.GMAIL_APP_PASSWORD!,
    imapHost: process.env.GMAIL_IMAP_HOST ?? "imap.gmail.com",
    imapPort: Number(process.env.GMAIL_IMAP_PORT ?? 993),
    smtpHost: process.env.GMAIL_SMTP_HOST ?? "smtp.gmail.com",
    smtpPort: Number(process.env.GMAIL_SMTP_PORT ?? 465),
  });
  const model = new LocalModelProvider({
    kind: "local",
    id: "lmstudio",
    baseURL: process.env.LOCAL_AI_BASE_URL!,
    model: process.env.LOCAL_AI_MODEL!,
  });

  console.log("model health:", await model.healthCheck());

  const t0 = Date.now();
  const msgs: EmailMessage[] = [];
  let token: string | undefined;
  while (msgs.length < N) {
    const r = await provider.search({
      query: "is:unread",
      pageToken: token,
      maxResults: Math.min(100, N - msgs.length),
    });
    msgs.push(...r.messages);
    token = r.nextPageToken;
    if (!token || r.messages.length === 0) break;
  }
  console.log(`fetched ${msgs.length} unread in ${Date.now() - t0}ms`);
  console.log(
    "sample:",
    msgs.slice(0, 3).map((m) => ({
      from: m.from,
      subject: m.subject?.slice(0, 50),
      labels: m.labelIds,
    })),
  );

  const { outcomes, stats } = await classifyInbox(model, msgs, {
    batchSize: 10,
    concurrency: 3,
    onProgress: (d, t) => process.stdout.write(`\r  LLM reps ${d}/${t}`),
  });
  process.stdout.write("\n");
  console.log("stats:", stats);

  const byId = new Map(msgs.map((m) => [m.id, m]));
  const counts: Record<string, number> = {};
  const important: ClassificationOutcome[] = [];
  for (const o of outcomes.values()) {
    counts[o.category] = (counts[o.category] ?? 0) + 1;
    if (o.important) important.push(o);
  }
  console.log("\n=== category breakdown ===");
  for (const [cat, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${cat.padEnd(14)} ${n}`);
  }
  console.log(`\n=== important flagged: ${important.length} ===`);
  for (const o of important.slice(0, 8)) {
    const m = byId.get(o.messageId);
    console.log(`  [${o.category}] ${m?.from} — ${m?.subject?.slice(0, 60)}`);
  }
  console.log("\n=== sample per category ===");
  const shown = new Set<string>();
  for (const o of outcomes.values()) {
    if (shown.has(o.category)) continue;
    shown.add(o.category);
    const m = byId.get(o.messageId);
    console.log(
      `  [${o.category}] (conf ${o.confidence}) ${m?.from} — ${m?.subject?.slice(0, 55)}`,
    );
  }

  await provider.close();
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
