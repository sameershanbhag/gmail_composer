All findings are verified against the actual code. Note one correction: the global findings reference `globals.css` line 103/117 and the four page titles use `text-2xl font-semibold` (confirmed in settings/page.tsx line 27). I now have everything needed to produce the consolidated list.

Here is the deduped, prioritized, implementation-ready fix list.

---

# UI Polish — Consolidated Fix List

Grouped by file, ordered high → low severity. Duplicate findings (e.g. the global cursor gap, condition-delete button) are merged. Trivial/subjective items dropped. Line numbers reflect the current source; verify the anchor text when editing.

---

## `src/components/ui/button.tsx` — fixes every button app-wide

### HIGH · Buttons show the arrow cursor (read as non-interactive)
Base `cva()` string has no `cursor-pointer`; base-ui renders a native `<button>` (arrow cursor) and there's no global `button { cursor: pointer }`. Affects every button in the app.
- In the base class (line 7), after `select-none` add: `cursor-pointer disabled:cursor-not-allowed`.
- `disabled:pointer-events-none` already suppresses hover; the explicit `disabled:cursor-not-allowed` is harmless and clear.

---

## `src/components/review/review-board.tsx`

### HIGH · Category dialog can't distinguish "loading" from "empty"
`rows.length === 0` shows `Loading…` forever when a category legitimately returns 0 rows (lines 431–435).
- Add `const [loadingRows, setLoadingRows] = useState(false);` set `true` at the top of `openCategory` (before fetch), `false` in `finally`.
- While `loadingRows`: render 3 skeleton rows — `{Array.from({length:3}).map((_,i)=>(<div key={i} className="flex items-center gap-3 px-4 py-3"><div className="h-9 flex-1 animate-pulse rounded-md bg-muted" /></div>))}`.
- When `!loadingRows && rows.length===0`: `<p className="py-8 text-center text-sm text-muted-foreground">No emails in this category.</p>`.

### HIGH · Approve/Reject state is color-only (a11y)
RowItem (lines 505–522) signals approved (filled) vs rejected (destructive) by color; SR/colorblind users get a static "Approve"/"Reject" name that never changes.
- Approve button: add `aria-pressed={approved} aria-label={approved ? "Approved" : "Approve"}`.
- Reject button: add `aria-pressed={rejected} aria-label={rejected ? "Rejected" : "Reject"}`.

### HIGH · Status accent text fails AA in dark mode (contrast)
Bare `text-emerald-600` / `text-amber-600` (no `dark:` variant) land ~2.9–3.3:1 on the dark card.
- Line 251: `accent="text-emerald-600 dark:text-emerald-400"`.
- Line 252: `accent="text-amber-600 dark:text-amber-400"`.
- Line 372: `className="text-emerald-600 dark:text-emerald-400"`.
- Line 376: `className="flex items-center gap-0.5 text-amber-600 dark:text-amber-400"`.

### HIGH · Reasoning sub-line illegible (contrast)
`text-muted-foreground/70` over the dark card is ~2.6:1 at `text-xs` (line 499).
- Change to `text-muted-foreground` (full token clears AA both modes). If a hierarchy step is wanted: `text-muted-foreground/80 dark:text-muted-foreground`.

### MEDIUM · Per-row Approve/Reject double-fire + no pending state
RowItem buttons fire async `rowAction` with no disabled/optimistic state; double-tap double-fires; 28px target is below ~36px touch (lines 504–523).
- Add `const [pendingId, setPendingId] = useState<string|null>(null)`; set around `await setStatus(...)` in `rowAction`.
- Pass `disabled={pendingId===row.id}` + spinner/opacity to both buttons.
- Bump size: `h-7 w-7` → `h-8 w-8 sm:h-7 sm:w-7`.

### MEDIUM · Apply progress block lingers stale + no failure styling
`applyRun && …` (lines 292–311) never clears on completion; no error color on `failed`.
- Gate wrapper: `{applyRun && (applying || applyRun.status==='failed') && (`.
- Status span: `<span className={cn('capitalize', applyRun.status==='failed' && 'text-destructive')}>`.
- On fail: `{applyRun.errorText && <p className="text-xs text-destructive">{applyRun.errorText}</p>}`.

### MEDIUM · `approveAll()` sequential POSTs with no progress
Only the single button disables via `busy` (lines 151–170); long loop reads frozen.
- `<Button variant="outline" size="sm" disabled={busy || totalPending===0} onClick={approveAll}>{busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />}{busy ? "Approving…" : "Approve all"}</Button>` — import `Loader2`.

### MEDIUM · Apply bar overflows / Apply label cramps at 375px
Right button group with long "Apply 1,000 to Gmail" (lines 270–289).
- Line 270: `<div className="flex w-full gap-2 sm:w-auto">`.
- Add `className="flex-1 sm:flex-none"` to both buttons.

### MEDIUM · Dialog RowItem subject can fail to truncate before the badge (375px)
Confidence Badge on `ml-auto` competes with the truncating subject (lines 485–493).
- Subject span: `<span className="min-w-0 flex-1 truncate text-sm font-medium">`.
- Badge: keep `shrink-0`, drop `ml-auto` (the `flex-1` subject now pushes it).

### MEDIUM · Decorative icons exposed to a11y tree
Add `aria-hidden="true"` to: category `<Icon>` (355), `<ActionIcon>` (360), empty-state `<Inbox>` (236), and every `<Star>` (317, 377, 486).

### MEDIUM · "Important" Star has no text equivalent
Standalone amber Star (line 486) is the only "important" signal on a row.
- Give it a name: `<Star aria-label="Important" role="img" className="h-3 w-3 shrink-0 text-amber-500" />` (or an `sr-only` span). Numeric "approved"/"important" counts already carry text — only the bare star needs this.

### MEDIUM · Stat-number hierarchy + font inconsistent
Top Stat tiles `text-2xl font-semibold` (463) vs category total `text-lg font-semibold` (364); neither uses the display font; digits jitter during polling.
- Line 364: `className="ml-auto text-xl font-display font-semibold tabular-nums"`.
- Line 463: `cn("text-2xl font-display font-semibold tabular-nums", accent)`.

### MEDIUM · Category cards never signal interactivity
`rounded-xl border bg-card p-4` with no hover/transition (line 346).
- `className="group flex flex-col rounded-xl border bg-card p-4 transition-colors hover:border-foreground/20"` (keep the explicit View button as the click target — card has multiple actions).

### MEDIUM · Category tile tints flat/faint in dark mode (contrast)
`CAT_META` reuses one string for both modes (lines 67–76); `Other` is dim-on-dim; `/10` tints wash out.
- `Other` (line 76): `color: "text-muted-foreground bg-muted dark:text-foreground/70"`.
- Colored tiles: append `dark:bg-{c}-500/20` per entry (e.g. Marketing → `"text-orange-500 bg-orange-500/10 dark:bg-orange-500/20"`).

### LOW · Apply-progress block not announced (a11y)
- On wrapper div (line 293): add `role="status" aria-live="polite"`.

### LOW · Category dialog has no `DialogDescription` (a11y warning)
- Add `<DialogDescription>` under the title (e.g. `Approve or reject individual suggestions in {openCat}.`), or pass `aria-describedby={undefined}` to `<DialogContent>`. (See dialog.tsx item for the shared description gap.)

### LOW · Empty-state link is a raw `<a>` (full reload, no hover)
Lines 238–240.
- `import Link from "next/link"` → `<Link href="/" className="text-primary underline underline-offset-2 transition-colors hover:text-primary/80">Scan</Link>`.

### LOW · StatusDot off-state nearly invisible in dark (contrast)
Line 209.
- `ok ? "bg-emerald-500" : "bg-muted-foreground/40 dark:bg-muted-foreground/60"`.

### LOW · Empty-state icon doesn't echo category tiles
Bare `h-8 w-8 opacity-40` (line 236) reads unrelated to populated cards.
- Wrap: `<span className="mx-auto mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Inbox className="h-5 w-5" /></span>`.

### LOW · Stat grid gap mismatches card grid
Line 249 `gap-3` → `gap-4` (match the `gap-4` category grid).

---

## `src/components/rules/rules-manager.tsx`

### HIGH · RuleDialog condition rows overflow at 375px
Fixed-width selects (`w-36` + `w-32`) + value input + delete exceed the ~311px inner width (lines 381–447).
- Row wrapper (382): `className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"`.
- Field SelectTrigger (389): `h-8 w-full sm:w-36`.
- Header Input (402): `h-8 w-full sm:w-32`.
- Op SelectTrigger (414): `h-8 w-full sm:w-32`.
- Value Input (427): `h-8 w-full flex-1 sm:w-auto`.

### HIGH · RuleDialog labels not associated with controls (a11y)
Plain `<label>` with no `htmlFor`; Name (355), Conditions (365), Category (469), Action (489), Flag-important (512), Priority (524) name nothing.
- `htmlFor`/`id` pairs for inputs: `<Label htmlFor="rule-name">Name</Label>` + `<Input id="rule-name" …/>`; `<Label htmlFor="rule-priority">Priority</Label>` + `<Input id="rule-priority" type="number" …/>`.
- Add `aria-label` to non-input controls: `<SelectTrigger aria-label="Category">`, `<SelectTrigger aria-label="Action">`, `<Switch aria-label="Flag as important" …/>`.

### HIGH · Condition-delete button is unnamed + no hover affordance (a11y + interaction)
Icon-only `<Trash2>` with no `aria-label` (lines 433–445); inconsistent with the list Edit/Delete which do have labels.
- `<Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-destructive" aria-label="Remove condition" onClick={…}>` and `<Trash2 aria-hidden="true" className="h-4 w-4" />`.

### MEDIUM · Accept / Save rule double-fire, no loading state
`accept()` (line 231) and `save()` / "Save rule" (line 539) fire async with no per-action disable/spinner; inconsistent with "Analyzing…" (194).
- Add `saving` boolean in `RuleDialog`/`save` (true before fetch, false in `finally`); render Save as `disabled={saving}` with `Loader2` + "Saving…".
- For `accept()`, track an accepting id and disable that button while the PATCH is in flight.

### MEDIUM · Decorative icons exposed (a11y)
Add `aria-hidden="true"` to `<Sparkles>` (193, 206), `<Plus>` (198, 462), `<Pencil>` (280), `<Trash2>` (290) — the condition-delete `<Trash2>` (444) is covered above.

### MEDIUM · Category/Action grid cramped at 375px
Hard-coded `grid grid-cols-2 gap-3` (467) truncates labels.
- `className="grid grid-cols-1 gap-3 sm:grid-cols-2"`.

### MEDIUM · Header row overflows at 375px
`flex items-center justify-between gap-3` with help text + 2-button group (line 181).
- `className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"`.

### MEDIUM · Proposed-rule action buttons scatter on wrap
Accept/Dismiss drop below left-aligned with no grouping (lines 231–235).
- Wrap them: `<div className="flex shrink-0 gap-2 sm:ml-auto">…</div>`.

### MEDIUM · "Important" badge low contrast in dark mode
`text-[10px] text-amber-600` on an outline badge (line 259).
- `className="h-4 px-1.5 text-xs text-amber-600 dark:text-amber-400 border-amber-500/30"` (also resolves the `text-[10px]` off-scale value — see below).

### MEDIUM · Rows have no hover feedback
Active rows (248) and proposed rows (216–218) are static with no row-level hover.
- Active row (248): `className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40"`.
- Proposed row (218): add `transition-colors hover:bg-muted/40`.

### MEDIUM · Off-scale badge sizes
`text-[10px]` magic value mixed with default `text-xs` badges.
- built-in badge (254): `className="h-4 px-1.5 text-xs"`. (important badge handled in its contrast item above.)

### LOW · Top-level stack tighter than rest of app
Line 180 `space-y-4` → `space-y-6` (matches scan/review/settings).

### LOW · Active-rules empty state has no next step
Line 297.
- `<SlidersHorizontal className="mx-auto mb-2 h-6 w-6 opacity-40" />` + `<p>No rules yet.</p>` + `<p className="mt-1 text-xs">Create one with "New rule", or "Analyze inbox" to get suggestions.</p>` (import `SlidersHorizontal`).

---

## `src/components/settings/model-settings.tsx`

### HIGH · Labels not associated with controls (a11y)
Endpoint (146), Model (154), API key (165), Provider (126) name nothing; clicking label doesn't focus.
- `<Label htmlFor="model-endpoint">Endpoint</Label>` + `<Input id="model-endpoint" …/>`; `<Label htmlFor="model-id">Model</Label>` + `<Input id="model-id" …/>`; `<Label htmlFor="model-apikey">API key</Label>` + `<Input id="model-apikey" …/>`.
- Provider: add `aria-label="Provider"` to `<SelectTrigger>` (line 128).

### HIGH · Save button has no in-flight feedback
`saving` state exists but label stays "Save" with no spinner (lines 183–185); inconsistent with Test (180).
- `<Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{saving ? "Saving…" : "Save"}</Button>` (`Loader2` already imported).

### HIGH · Connection-OK indicator fails AA in dark (contrast)
Bare `text-emerald-600` (line 112), ~2.9:1 on dark card.
- `result.ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"`.

### MEDIUM · Connection result color-only + not announced (a11y)
Span (line 109) isn't a live region; icons not hidden.
- Add `role="status" aria-live="polite"` to the span; add `aria-hidden="true"` to `<CheckCircle2>` and `<XCircle>`.

### LOW · Section title size unsystematic
`<h2 className="font-medium">` (line 107) — no size token.
- `<h2 className="text-sm font-medium">` (matches review/rules section titles).

---

## `src/components/scan/scan-panel.tsx`

### HIGH · StatusDot health is color-only (a11y)
Emerald vs muted dot with no text alt (lines 204–213).
- `<span … role="img" aria-label={ok ? "Connected" : "Not connected"} />` (pass a contextual label so Connection vs Model differ).

### HIGH · Model-error warning fails AA in dark (contrast)
`text-amber-600` (line 134).
- `className="text-xs text-amber-600 dark:text-amber-400"`.

### MEDIUM · No loading/error state for initial status — false "disconnected" flash
`status` null → "No mailbox configured" + grey dot; `.catch(()=>{})` stays silent; model shows "…" forever (lines 50–55, 117–130).
- Add `const [loaded, setLoaded] = useState(false);` set in `.finally`. While `!loaded`, render skeletons (`<div className="h-4 w-40 animate-pulse rounded bg-muted" />`) instead of the fallback.
- In `.catch`, set an error state and show `<p className="text-xs text-destructive">Couldn't load status — is the dev server running?</p>`.

### MEDIUM · "Review suggestions →" link lacks button affordances
Anchor styled as a primary button — no cursor/press feedback, ~32px height (lines 188–193).
- `className="inline-flex items-center rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 active:translate-y-px cursor-pointer"`.

### LOW · Primary Scan button has no spinner
Shows "Scanning…" text only (line 170).
- `{active ? (<><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Scanning…</>) : \`Scan ${limit.toLocaleString()} unread\`}` (import `Loader2`).

### LOW · Raw internal statuses + 0/0 "stuck" bar
`{run.status}` surfaces "starting"/"queued"; optimistic seed sits at 0% "0 / 0" (lines 81, 176).
- Map labels: `{starting:'Preparing…', running:'Scanning…', completed:'Done', failed:'Failed'}`; when `run.total === 0 && active`, render Progress without a numeric value or add `animate-pulse` to the bar wrapper.

### LOW · No persistent failed-run state
Error lives only in a transient toast (lines 183–195).
- Add: `{run.status === 'failed' && <p className="pt-1 text-sm text-destructive">{run.errorText || 'Scan failed'}</p>}`.

### LOW · Run progress not announced (a11y)
- On the run-status div (line 174): add `role="status" aria-live="polite"`.

### LOW · Inner panel radius breaks the `rounded-xl` convention
Line 174 `rounded-lg` → `rounded-xl` (matches the review apply box).

### LOW · Model-id chip invisible boundary in dark
`bg-muted` on the dark card (line 129).
- `className="rounded bg-muted px-1.5 py-0.5 text-xs dark:bg-white/10"`.

---

## `src/components/shell/app-shell.tsx`

### MEDIUM · Unnamed `<nav>` landmarks + active page not exposed (a11y)
Two `<nav>` with no name (39, 76); active conveyed by color/weight only.
- `<nav aria-label="Primary">` (sidebar) and `<nav aria-label="Primary mobile">` (bottom).
- On each active `<Link>`: `aria-current={active ? "page" : undefined}`.
- Add `aria-hidden="true"` to both nav `<Icon>` (53, 88) and both brand `<Inbox>` (33, 69).

### MEDIUM · Scrolled content butts against bottom nav
Bottom nav is in-flow, not fixed; `<main>` has no bottom clearance (line 75).
- `<main className="flex-1 overflow-y-auto pb-4 sm:pb-0">`.

### LOW · Bottom-nav color change snaps + weak target/affordance
No transition; tap target only as tall as text+icon (lines 83–90).
- Link className: `cn("flex flex-1 flex-col items-center gap-0.5 py-1.5 text-xs transition-colors", active ? "text-primary" : "text-muted-foreground")` (`flex-1` widens hit area; sidebar already has `transition-colors`).

---

## `src/components/ui/dialog.tsx`

### MEDIUM · Close icon exposed + no description support (a11y)
`<XIcon>` not hidden (line 73; `sr-only "Close"` already names the button); no `aria-describedby` path, so base-ui warns.
- `<XIcon aria-hidden="true" />`.
- Either render a `<DialogDescription>` per dialog, or pass `aria-describedby={undefined}` on `<DialogContent>` where no description is intended (silences the warning).

---

## `src/components/shell/theme-toggle.tsx`

### LOW · Decorative icons not hidden (a11y)
Button already has `aria-label="Toggle theme"` (good); Sun/Moon add tree noise (lines 16–17).
- `<Sun aria-hidden="true" …/>` and `<Moon aria-hidden="true" …/>`.

---

## `src/app/globals.css`

### MEDIUM · Dark-mode borders nearly invisible (contrast)
`--border: oklch(1 0 0 / 10%)` between two dark greys is ~1.2:1; `divide-y`/`border-t` structure disappears.
- Line 103: `--border: oklch(1 0 0 / 14%);`
- Line 117: `--sidebar-border: oklch(1 0 0 / 14%);`

---

## Page files — `src/app/{page,review/page,rules/page,settings/page}.tsx`

### MEDIUM · Page `<h1>` under-emphasized for a display-font app
All four titles are `text-2xl font-semibold`, only one step above card titles.
- Change each to `text-3xl font-semibold tracking-tight`: `page.tsx` (line 9), `review/page.tsx` (13), `rules/page.tsx` (30), `settings/page.tsx` (27).

### MEDIUM · Lede paragraph has no max-width or size token
Runs full width (worse on the `max-w-5xl` Review page) and renders at 16px.
- Each lede → `mt-1 max-w-prose text-sm text-muted-foreground`: `page.tsx` (10), `review/page.tsx` (14), `rules/page.tsx` (31), `settings/page.tsx` (28).

### LOW · `src/app/settings/page.tsx` — Row value won't truncate at 375px
Value span lacks `min-w-0`, so a long email squeezes the label instead (lines 12–13).
- Label (12): `<span className="shrink-0 text-muted-foreground">{label}</span>`.
- Value (13): `<span className="min-w-0 truncate font-medium">{value}</span>`.

### LOW · `src/app/settings/page.tsx` — section title spacing inconsistent
Mailbox uses `mb-2`, Categories `mb-3` (lines 35, 47).
- Both sections: add `space-y-2` to the `<section>` and change the `<h2>` to `text-sm font-medium` (drop the manual `mb-*`), matching ModelSettings.

---

### Cross-cutting (Visual Consistency) — one decision, applied broadly

**MEDIUM · Two card edge treatments coexist.** The shadcn `<Card>` (scan-panel) uses `border-0 ring-1 ring-foreground/10`; every hand-rolled panel uses `rounded-xl border bg-card`. Standardize on **one**. Preferred: convert hand-rolled panels (review-board apply bar/applyRun/Needs-attention/Stat/category card, settings sections, rules proposed-box/list) to the shadcn `<Card>` primitive — or at minimum swap `border` → `border-0 ring-1 ring-foreground/10` so all panels share identical hairlines. Track as a single follow-up; do not mix per-file.

---

### Dropped as trivial/subjective
- review-board icon-tile size taxonomy (sidebar vs header vs category) — cosmetic, no fix beyond the empty-state tile already listed.
- review-board internal `gap-2` apply-row vs grid gaps beyond the stat-grid alignment already covered.
- "starting"-status seed cosmetics beyond the friendly-label fix already listed.
- Review page `loadImportant()` pop-in skeleton (low, layout-shift only) and settings paragraph copy — left to discretion; not load-bearing.