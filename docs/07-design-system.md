# 7. UI Design System — "Passbook"

The interface is a bank passbook that also knows the future: the past prints line
by line with a running balance, and the projection continues on the same page in
lighter ink below a perforated **Today** line. (The tokens of record live in
`/DESIGN.md` at the repo root; this page explains how to use them.)

## Colour

| Role | Token | Light | Dark | Use |
|---|---|---|---|---|
| Page | `paper` | #eef1ee | #0f1824 | App background |
| Panel | `sheet` / `sheet-2` | #fafbf9 / #f3f5f2 | #152131 / #1a283a | Panels; headers, inputs |
| Text | `ink` / `ink-2` / `ink-3` | blue-black → grey | paper-tinted | Body / secondary / labels |
| Cover | `cloth` | #1c3557 | #172b47 | Sidebar and the **one reversed plate per screen** (the figure that matters most) |
| Action | `stamp` | #2a4b96 | #8eaaf0 | Primary buttons, focus, the Verified stamp |
| Principal | `principal` | #2c7a47 | #67bd86 | Principal repaid, progress |
| Interest | `interest` / `interest-fill` | #a8700f / #d79a2b | #e3aa4d | Interest (text / chart fills) |
| Overdue | `overdue` | #b3322a | #f07a6b | Overdue, destructive actions |
| Projection | `projected` | #8a93a0 | #6d7a8e | Future rows and dashed lines |

Colour never carries meaning alone: every status has a word and/or icon
(`Overdue ⚠`, `Verified` stamp vs dotted `Estimated`, legends with percentages).

## Type

Public Sans (variable, self-hosted) for everything. Tabular lining figures (`.num`)
on every amount; paise render at 55% opacity so rupees read first. Scale: 11 / 13 /
14 / 15 / 22–24 / 34–40 px. No display face, no monospace costume.

## Components (`src/components/ui`)

Button (primary / secondary / ghost / danger / link), Input, MoneyInput (₹ prefix),
native Select, Field (label + hint/error, wired with `aria-*`), Dialog,
ConfirmDialog, Tabs + Segmented, Switch, Checkbox, Tooltip, Popover, DropdownMenu,
Badge, Skeleton, RepaymentBar, Panel/PanelHeader, EmptyState, ErrorState.

Domain: `Amount`, `SplitBar`, `VerificationMark`, `TodayPerforation`, `DueBadge`,
`LoanStatusBadge`, `BalanceChart`, `RepaymentBars`, `PlannedActualChart`,
`ComparePaths`, `FigureList`.

## Motion

Only state change, feedback and overlays move. Buttons press to `scale(0.97)`
(160 ms, `--ease-out`); linked tiles lift 2 px on fine pointers only; popovers
scale from their trigger (160 ms); dialogs 220 ms; the mobile drawer slides with
`--ease-drawer`. No page-load choreography, no scroll reveals, no chart
entrance animation. `prefers-reduced-motion` collapses all of it.

## Layout

Collapsible 244 px / 68 px sidebar (state remembered), mobile drawer below 1024 px,
sticky top bar with the global **Record payment** action. Content max 1320 px.

Responsive rules (enforced by `frontend/e2e/responsive.spec.ts` at 320–1440 px, both themes):

- **Every `grid` declares a base column**: `grid grid-cols-1 …` (Tailwind's
  `minmax(0,1fr)`), with wider layouts added at breakpoints. An implicit grid
  column is `auto` and grows to its widest child's min-content (a table, a
  nowrap amount, a scroll row), pushing the page past the viewport. Multi-column
  tracks likewise use `minmax(0, …)`.
- Wide content scrolls inside its own container (`overflow-x-auto` on tables,
  tab rows, the report list), never the page. No page-level `overflow-x-hidden`.
- Display figures on plates size to their panel:
  `@container` on the panel, `text-[clamp(1.25rem,10.5cqi,<desktop size>)]` on
  the figure, so ₹ crore values never wrap or clip.
- Touch screens (`pointer: coarse`): compact controls carry `touch-target`
  (an invisible ≥44×44 px hit area, no visual change); form fields become
  44 px tall with 16 px text (no iOS focus zoom); menu items and drawer links
  grow to 44 px.
