import type { RuleDefinition, RuleOutcome } from "./types";

export interface BuiltinRule {
  name: string;
  description: string;
  theme: string;
  priority: number; // lower wins
  conditions: RuleDefinition;
  outcome: RuleOutcome;
}

/**
 * Starter use-cases shipped as editable rules. Important-keeping rules have the
 * lowest priority numbers so they win over generic "archive" rules (e.g. a
 * security alert that also carries a List-Unsubscribe header is NOT archived).
 */
export const BUILTIN_RULES: BuiltinRule[] = [
  {
    name: "Security & sign-in alerts",
    description: "New device, suspicious activity, password changes — keep in inbox, flag important.",
    theme: "notifications",
    priority: 10,
    conditions: {
      match: "any",
      conditions: [
        { field: "subject", op: "regex", value: "new sign-?in|new device|suspicious|password (changed|reset)|security alert|unusual activity|unauthorized" },
      ],
    },
    outcome: { category: "Updates", action: "label", important: true },
  },
  {
    name: "OTP & verification codes",
    description: "One-time passcodes and 2FA — keep in inbox, flag important.",
    theme: "extraction",
    priority: 15,
    conditions: {
      match: "any",
      conditions: [
        { field: "subject", op: "regex", value: "\\botp\\b|one-?time (code|password|passcode)|verification code|2fa|verify your|security code|login code" },
      ],
    },
    outcome: { category: "Updates", action: "label", important: true },
  },
  {
    name: "Receipts & invoices",
    description: "Purchase receipts, invoices, order confirmations — keep in inbox, flag important.",
    theme: "extraction",
    priority: 20,
    conditions: {
      match: "any",
      conditions: [
        { field: "subject", op: "regex", value: "receipt|invoice|order confirm(ation|ed)?|payment (received|confirmation)|your order|tax (invoice|certificate)|e-?tds" },
      ],
    },
    outcome: { category: "Transactional", action: "label", important: true },
  },
  {
    name: "Bank & financial statements",
    description: "Account statements and summaries — keep in inbox, flag important.",
    theme: "extraction",
    priority: 25,
    conditions: {
      match: "any",
      conditions: [
        { field: "subject", op: "regex", value: "(e-?)?statement|account summary|monthly summary|portfolio (summary|statement)" },
      ],
    },
    outcome: { category: "Transactional", action: "label", important: true },
  },
  {
    name: "Shipping & delivery",
    description: "Tracking and delivery updates — label, keep in inbox.",
    theme: "extraction",
    priority: 30,
    conditions: {
      match: "any",
      conditions: [
        { field: "subject", op: "regex", value: "shipped|out for delivery|tracking (number|#|info)|delivered|on its way|arriving|parcel" },
      ],
    },
    outcome: { category: "Transactional", action: "label" },
  },
  {
    name: "Social networks",
    description: "LinkedIn, Facebook, X, Instagram, Reddit notifications — archive.",
    theme: "notifications",
    priority: 45,
    conditions: {
      match: "any",
      conditions: [
        { field: "fromDomain", op: "contains", value: "linkedin.com" },
        { field: "fromDomain", op: "contains", value: "facebook" },
        { field: "fromDomain", op: "contains", value: "twitter.com" },
        { field: "fromDomain", op: "contains", value: "instagram.com" },
        { field: "fromDomain", op: "contains", value: "reddit" },
        { field: "fromDomain", op: "contains", value: "nextdoor.com" },
      ],
    },
    outcome: { category: "Social", action: "archive" },
  },
  {
    name: "Developer notifications",
    description: "GitHub, GitLab, Atlassian, CI alerts — archive.",
    theme: "notifications",
    priority: 50,
    conditions: {
      match: "any",
      conditions: [
        { field: "fromDomain", op: "contains", value: "github.com" },
        { field: "fromDomain", op: "contains", value: "gitlab.com" },
        { field: "fromDomain", op: "contains", value: "atlassian" },
        { field: "fromDomain", op: "contains", value: "bitbucket.org" },
        { field: "fromDomain", op: "contains", value: "circleci.com" },
      ],
    },
    outcome: { category: "Notifications", action: "archive" },
  },
  {
    name: "Newsletters & mailing lists",
    description: "Anything with a List-Id header — archive as newsletter.",
    theme: "cleanup",
    priority: 60,
    conditions: {
      match: "all",
      conditions: [{ field: "header", headerName: "list-id", op: "exists" }],
    },
    outcome: { category: "Newsletter", action: "archive" },
  },
  {
    name: "Promotions & sales",
    description: "Unsubscribe-able mail with sale wording — archive as marketing.",
    theme: "cleanup",
    priority: 70,
    conditions: {
      match: "all",
      conditions: [
        { field: "header", headerName: "list-unsubscribe", op: "exists" },
        { field: "subject", op: "regex", value: "\\bsale\\b|%\\s*off|\\bdeal(s)?\\b|discount|coupon|\\boffer\\b|clearance|save (up to|big)|limited time|ends (tonight|today|soon)|black friday|cyber monday" },
      ],
    },
    outcome: { category: "Marketing", action: "archive" },
  },
];
