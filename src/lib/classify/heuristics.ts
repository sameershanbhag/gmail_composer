import type { EmailMessage } from "@/lib/email/types";
import { senderDomain } from "./grouping";
import type { Category } from "./taxonomy";

/**
 * Stage A — zero-cost header/domain heuristics. Resolves obvious bulk mail with
 * NO LLM call (high precision), and produces a `signals` summary fed to the LLM
 * for the messages it cannot resolve. Anything left undefined defers to the LLM.
 */
export interface HeuristicResult {
  category?: Category;
  strength: number; // 0..1
  important: boolean;
  signals: string[];
}

const NOREPLY_RE =
  /no[-_.]?reply|do[-_.]?not[-_.]?reply|donotreply|notification|notifications?@|mailer@|mailer-daemon|bounce|automated|postmaster|updates?@|alerts?@/i;
const SECURITY_RE =
  /password|sign[-\s]?in|log[-\s]?in|verif(y|ication)|security alert|suspicious|2fa|one[-\s]?time|\botp\b|\bcode\b|unauthorized|new device|new sign-?in/i;
const ACTION_RE =
  /invoice|payment due|past due|overdue|interview|expires?|action required|final notice|deadline|respond by|due (on|by|date)/i;
const MARKETING_RE =
  /\bsale\b|% ?off|\bdeal(s)?\b|\bsave\b|\boffer\b|\bcoupon\b|\bfree\b|\bshop\b|discount|clearance|limited time|ends (tonight|today|soon)|preapproved|cashback|\bpromo\b|black friday|cyber monday|buy now|new arrival/i;
const TRANSACTIONAL_RE =
  /receipt|invoice|\border\b|shipped|shipping|delivery|delivered|payment|statement|booking|confirmation|confirmed|certificate|trade confirm|e-?tds|refund|transaction|has arrived|out for delivery/i;

// Subdomain-aware domain membership (e.g. notifications.github.com ⊂ github.com)
const NOTIFICATION_DOMAINS = [
  "github.com", "gitlab.com", "atlassian.net", "atlassian.com", "bitbucket.org",
  "circleci.com", "vercel.com", "netlify.com", "npmjs.com", "pagerduty.com",
  "datadoghq.com", "sentry.io", "slack.com", "asana.com", "trello.com",
  "linear.app", "notion.so", "calendly.com", "zoom.us", "docusign.net",
  "statuspage.io", "jira.com",
];
const SOCIAL_DOMAINS = [
  "linkedin.com", "twitter.com", "x.com", "facebook.com", "facebookmail.com",
  "instagram.com", "meta.com", "reddit.com", "redditmail.com", "quora.com",
  "pinterest.com", "tiktok.com", "discord.com", "nextdoor.com",
];

function inDomainList(domain: string, list: string[]): boolean {
  return list.some((d) => domain === d || domain.endsWith("." + d));
}

function gmailCategory(labelIds: string[]): string | undefined {
  const l = labelIds.join(" ").toLowerCase();
  if (l.includes("promotions")) return "PROMOTIONS";
  if (l.includes("social")) return "SOCIAL";
  if (l.includes("forums")) return "FORUMS";
  if (l.includes("updates")) return "UPDATES";
  return undefined;
}

export function runHeuristics(m: EmailMessage): HeuristicResult {
  const h = m.headers ?? {};
  const from = (m.from || "").toLowerCase();
  const subject = (m.subject || "").toLowerCase();
  const domain = senderDomain(from);
  const signals: string[] = [];
  let bulk = 0;

  const hasUnsub = Boolean(h["list-unsubscribe"]);
  const hasListId = Boolean(h["list-id"]);
  if (hasUnsub) {
    signals.push("List-Unsubscribe");
    bulk++;
  }
  if (hasListId) {
    signals.push("List-Id");
    bulk++;
  }
  const prec = (h["precedence"] || "").toLowerCase();
  if (/bulk|list|junk/.test(prec)) {
    signals.push(`Precedence:${prec}`);
    bulk++;
  }
  const autoSub = (h["auto-submitted"] || "").toLowerCase();
  if (autoSub && autoSub !== "no") {
    signals.push("Auto-Submitted");
    bulk++;
  }
  const noreply = NOREPLY_RE.test(from);
  if (noreply) signals.push("no-reply sender");

  const gcat = gmailCategory(m.labelIds ?? []);
  if (gcat) signals.push(`Gmail:${gcat}`);

  const important = SECURITY_RE.test(subject) || ACTION_RE.test(subject);
  if (important) signals.push("security/action keyword");

  // High-precision auto-resolution (order matters: most specific first).
  let category: Category | undefined;
  let strength = 0;

  if (inDomainList(domain, SOCIAL_DOMAINS) || gcat === "SOCIAL") {
    category = "Social";
    strength = 0.88;
  } else if (inDomainList(domain, NOTIFICATION_DOMAINS)) {
    category = "Notifications";
    strength = 0.88;
  } else if (gcat === "PROMOTIONS") {
    category = "Marketing";
    strength = 0.9;
  } else if (hasUnsub && MARKETING_RE.test(subject) && !important) {
    category = "Marketing";
    strength = 0.85;
  } else if (hasListId && !important) {
    // Mailing-list / digest content not already matched as a notification.
    category = "Newsletter";
    strength = 0.8;
  } else if (noreply && TRANSACTIONAL_RE.test(subject)) {
    category = "Transactional";
    strength = 0.82;
  }

  return { category, strength, important, signals };
}

export function headerSummary(r: HeuristicResult): string {
  return r.signals.length ? r.signals.join("; ") : "none";
}
