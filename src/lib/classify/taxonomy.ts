/** The default category taxonomy (10 labels). Small + well-defined for reliable
 * local classification. Mapped to Gmail labels nested under a `Triage/` parent. */

export type Category =
  | "Marketing"
  | "Newsletter"
  | "Notifications"
  | "Social"
  | "Transactional"
  | "Updates"
  | "Personal"
  | "Work"
  | "Spam"
  | "Other";

export type Disposition = "auto" | "review" | "review_trash";

export interface CategoryDef {
  name: Category;
  description: string;
  disposition: Disposition;
}

export const TAXONOMY: CategoryDef[] = [
  {
    name: "Marketing",
    description:
      "promotional/sales emails, usually with List-Unsubscribe and Gmail PROMOTIONS",
    disposition: "auto",
  },
  {
    name: "Newsletter",
    description:
      "subscribed editorial/digests, mailing lists (List-Id present)",
    disposition: "auto",
  },
  {
    name: "Notifications",
    description:
      "automated app/service alerts (GitHub, Jira, CI, app updates)",
    disposition: "auto",
  },
  {
    name: "Social",
    description: "social-network notifications (LinkedIn, X, Facebook, etc.)",
    disposition: "auto",
  },
  {
    name: "Transactional",
    description:
      "receipts, orders, shipping, invoices, statements, bookings, confirmations",
    disposition: "auto",
  },
  {
    name: "Updates",
    description: "account/policy/security status changes and alerts",
    disposition: "review",
  },
  {
    name: "Personal",
    description: "human-written, non-work messages",
    disposition: "review",
  },
  {
    name: "Work",
    description: "human or job-related messages needing attention",
    disposition: "review",
  },
  {
    name: "Spam",
    description: "unsolicited junk/phishing (distinct from opted-in Marketing)",
    disposition: "review_trash",
  },
  {
    name: "Other",
    description: "doesn't fit cleanly; forces a review look",
    disposition: "review",
  },
];

export const CATEGORY_NAMES = TAXONOMY.map((c) => c.name) as [
  Category,
  ...Category[],
];

const DEF_BY_NAME = new Map(TAXONOMY.map((c) => [c.name, c]));
export function categoryDef(name: Category): CategoryDef {
  return DEF_BY_NAME.get(name) ?? TAXONOMY[TAXONOMY.length - 1];
}

/** Gmail label path a category maps to (nested + non-destructive). */
export function categoryLabel(name: Category): string {
  return `Triage/${name}`;
}
