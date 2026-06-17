import type { Category } from "./taxonomy";

export type ApplyAction = "label" | "archive" | "trash";

/** Bulk buckets get archived out of the inbox; Spam goes to Trash; the rest are
 * labeled but kept in the inbox (they may need attention). All reversible. */
const ARCHIVE_CATEGORIES: Category[] = [
  "Marketing",
  "Newsletter",
  "Notifications",
  "Social",
];

export function defaultActionFor(category: Category): ApplyAction {
  if (category === "Spam") return "trash";
  if (ARCHIVE_CATEGORIES.includes(category)) return "archive";
  return "label";
}

export function actionVerb(a: ApplyAction): string {
  return a === "archive"
    ? "Label + Archive"
    : a === "trash"
      ? "Label + Trash"
      : "Label";
}
