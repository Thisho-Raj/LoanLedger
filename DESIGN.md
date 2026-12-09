---
name: LoanLedger
description: A private passbook for personal debt that prints the past line by line and continues the future in lighter ink.
colors:
  paper: "#eef1ee"
  sheet: "#fafbf9"
  sheet-2: "#f3f5f2"
  ink: "#17202e"
  ink-2: "#4a5464"
  ink-3: "#6b7482"
  rule: "#d8ddd8"
  rule-2: "#c3cac4"
  cloth: "#1c3557"
  cloth-2: "#24426a"
  cloth-ink: "#ece6d6"
  cloth-ink-2: "#b6c3d6"
  stamp: "#2a4b96"
  stamp-ink: "#ffffff"
  stamp-soft: "#e3e9f6"
  stamp-on-cloth: "#8fb4e6"
  principal: "#2c7a47"
  principal-soft: "#e1efe5"
  principal-on-cloth: "#7fcf9b"
  interest: "#a8700f"
  interest-fill: "#d79a2b"
  interest-soft: "#f6ecd7"
  overdue: "#b3322a"
  overdue-soft: "#f6e1de"
  projected: "#8a93a0"
typography:
  display:
    fontFamily: "Public Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.02em"
    fontFeature: "\"tnum\" 1, \"lnum\" 1"
  headline:
    fontFamily: "Public Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.012em"
  title:
    fontFamily: "Public Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "Public Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  body-small:
    fontFamily: "Public Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Public Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.33
  badge:
    fontFamily: "Public Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.01em"
  stamp:
    fontFamily: "Public Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.625rem"
    fontWeight: 700
    lineHeight: "14px"
    letterSpacing: "0.08em"
  figure:
    fontFamily: "Public Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    fontFeature: "\"tnum\" 1, \"lnum\" 1"
rounded:
  stamp: "3px"
  sm: "4px"
  md: "6px"
  lg: "8px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.stamp}"
    textColor: "{colors.stamp-ink}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  button-secondary-hover:
    backgroundColor: "{colors.sheet-2}"
  button-ghost:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  button-ghost-hover:
    backgroundColor: "{colors.sheet-2}"
    textColor: "{colors.ink}"
  button-danger:
    backgroundColor: "{colors.overdue}"
    textColor: "{colors.stamp-ink}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  input:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "36px"
  panel:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.lg}"
    padding: "16px 20px"
  cloth-plate:
    backgroundColor: "{colors.cloth}"
    textColor: "{colors.cloth-ink}"
    rounded: "{rounded.lg}"
    padding: "24px"
  nav-item:
    textColor: "{colors.cloth-ink-2}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "36px"
  nav-item-active:
    textColor: "{colors.cloth-ink}"
  badge-principal:
    backgroundColor: "{colors.principal-soft}"
    textColor: "{colors.principal}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    padding: "2px 6px"
  badge-interest:
    backgroundColor: "{colors.interest-soft}"
    textColor: "{colors.interest}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    padding: "2px 6px"
  badge-overdue:
    backgroundColor: "{colors.overdue-soft}"
    textColor: "{colors.overdue}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    padding: "2px 6px"
  badge-stamp:
    backgroundColor: "{colors.stamp-soft}"
    textColor: "{colors.stamp}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    padding: "2px 6px"
  verified-stamp:
    textColor: "{colors.stamp}"
    typography: "{typography.stamp}"
    rounded: "{rounded.stamp}"
    padding: "1px 6px"
  today-perforation-chip:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.full}"
    padding: "2px 10px"
  tooltip:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.md}"
    padding: "6px 10px"
---

# Design System: LoanLedger

## Overview

**Creative North Star: "The Passbook That Knows the Future"**

LoanLedger is a bank passbook carried into software. The shell is its navy cloth cover; the working surface is pale, cool passbook stock; text is blue-black stamp-pad ink. The past is printed line by line with a running balance, and the future continues on the same page in a lighter projection ink below a perforated "Today" divider. Bank-verified lines carry an inked teller stamp; model estimates carry a dotted pencil underline. The system is dense where a ledger is dense (tables, figure lists) and calm everywhere else.

The palette is restrained to paper neutrals, one navy cover, one teller-stamp blue for verified marks and primary actions, and three semantic money colours fixed by the product: principal green, interest amber, overdue red. One family, Public Sans, does every job, with tabular lining figures on every amount. Corners are small (4 to 8px), rules are hairline, depth is a quiet sheet shadow on lifted layers. There is no glass and no decorative gradient. The dark theme is the same passbook read under a desk lamp at night: a warm, low-chroma ground with cream ink, the navy cover kept navy.

The world refuses the category default of a dashboard made of floating KPI cards with sparklines and a blue accent. Figures sit in definition lists and passbook tables; the single reversed navy plate is the only "hero" figure.

**Key Characteristics:**
- Navy cloth cover (sidebar, reversed plate) around cool paper pages.
- Ruled lines live inside ledger tables only; panels are bordered sheets, not ruled paper.
- Every amount in tabular lining numerals; paise dimmed so rupees read first.
- Verified vs Estimated is carried by shape and wording (stamp vs dotted underline), never colour alone.
- Projected rows below a perforated "Today" divider in lighter projection ink.
- Light theme is office daylight; dark theme is a warm lamp-lit desk.

## Colors

Paper neutrals and a navy cover carry the page; teller blue and three money colours are the only voices with chroma.

### Primary
- **Teller-Stamp Blue** (stamp): primary buttons, the Verified stamp, links, checked switches and checkboxes, focus rings, the caret and the actual-balance line in charts. Its soft tint (stamp-soft) backs the Active badge and text selection.
- **Navy Cloth** (cloth, cloth-2): the cover material. The sidebar, the mobile navigation sheet and the one reversed figure plate on the dashboard. Flat colour, no weave, no sheen.
- **Cream Lettering** (cloth-ink, cloth-ink-2): text on cloth; the secondary cream-blue for labels and inactive nav items.
- **Stamp on Cloth** (stamp-on-cloth): the paler stamp blue used where the stamp mark or logo bars sit on navy cloth.

### Secondary
- **Principal Green** (principal, principal-soft): principal repaid, Paid and Closed badges, the principal column, repayment progress bars and principal chart fills. **Principal on Cloth** (principal-on-cloth) is the brighter green for the progress bar on the reversed plate.

### Tertiary
- **Interest Amber** (interest, interest-fill, interest-soft): the interest column, Paid-late badge and interest totals. interest is darkened for text contrast; interest-fill is the brighter amber for bars and chart fills only.
- **Overdue Red** (overdue, overdue-soft): overdue rows, alerts, danger buttons and invalid fields. Always paired with an icon and the word.

### Neutral
- **Passbook Paper** (paper): the page ground behind everything.
- **Sheet** (sheet): panels, tables, dialogs, popovers and inputs.
- **Sheet Two** (sheet-2): the second neutral layer: table headers, hover rows, non-payment ledger rows, dialog footers, segmented-control track.
- **Stamp-Pad Ink** (ink, ink-2, ink-3): primary text, secondary text, tertiary labels and captions (ink-3 holds 4.6:1 on sheet).
- **Hairline Rules** (rule, rule-2): rule is the ledger row line and panel border; rule-2 is input and secondary-button borders, perforation dots and scrollbar thumbs.
- **Projection Ink** (projected): the lighter ink for every projected row, projected chart lines and scheduled bars.

### Dark theme (desk lamp at night)
The dark theme redefines the same roles; no component carries its own dark colours. Ground and sheets are warm and low-chroma: paper #181715, sheet #201f1c, sheet-2 #282623; ink #ece6d8 / #c3bcae / #9b9486; rule #34312c / #46423b. The cover stays navy (cloth #1f3a60, cloth-2 #27466f, cloth-ink #ebe6d9, cloth-ink-2 #92a3bd). Accents lift for contrast: stamp #8eaaf0 with dark stamp-ink #0c1628 and stamp-soft #1d2d4d; principal #67bd86 / soft #15301f; interest #e3aa4d / fill #d99a35 / soft #34280f; overdue #f07a6b / soft #3a1915; projected #847e73.

### Named Rules
**The Money Colour Rule.** Green means principal, amber means interest, red means overdue, everywhere: columns, badges, bars and charts. No other meaning may borrow these hues, and none of them appears without a label, icon or word beside it.

**The One Stamp Rule.** Teller-stamp blue is the only action and verification colour. It marks what the user can do and what the bank confirmed; it is not decoration.

**The Lamp Rule.** The dark theme is warm and low-chroma, never a cool blue-black. Only the cloth cover stays navy.

## Typography

**Display Font:** Public Sans Variable (with ui-sans-serif, system-ui)
**Body Font:** Public Sans Variable
**Label/Mono Font:** Public Sans with tabular lining figures; no separate mono.

**Character:** A plain civic grotesque, the type of forms and statements. Hierarchy comes from size and weight steps, not from a second family.

### Hierarchy
- **Display** (600, 40px / 34px on phones, line-height 1, -0.02em): the total-outstanding figure on the reversed plate. One per screen.
- **Headline** (600, 24px / 22px on phones, tight): page titles.
- **Title** (600, 15px): panel and empty-state titles; dialog titles step up to 16px.
- **Body** (400, 14px): table cells, form text, menu items. Prose caps at max-w-2xl for page descriptions, max-w-sm in empty states.
- **Body Small** (400 to 500, 13px): figure-list labels, legends, secondary row text, small buttons.
- **Label** (500, 12px): table column headers (ink-3, sentence case), captions, hints.
- **Badge** (600, 11px, +0.01em): status badges.
- **Stamp** (700, 10px, +0.08em, uppercase): the Verified mark only; the Today chip uses the same uppercase tracking at 11px.

### Named Rules
**The Tabular Figure Rule.** Every amount, date, rate, percentage and count renders with tabular lining numerals. Body text keeps proportional figures; figures switch to tabular explicitly. Paise are dimmed to 55% opacity so rupees read first.

**The One Family Rule.** Public Sans does display, body and labels. Weight and size carry hierarchy.

**The Stamp Lettering Rule.** Uppercase tracked lettering belongs to in-world marks (the Verified stamp, the Today perforation chip, the date stub's month). It is not a heading style and never sits above a title as a label.

## Layout

A fixed navy sidebar (244px, collapsing to a 68px icon rail) frames a paper workspace from the lg breakpoint (1024px); below it the sidebar becomes a 272px cloth sheet that slides in from the left. A sticky 56px top bar on the paper ground holds the menu toggle, Record payment (primary) and the account menu. Content is centred to a 1320px measure with 16px gutters on phones and 24px from sm (640px).

Panels stack with a 20px gap; panel headers pad 16px, 20px from sm. Two-column compositions use uneven grids (for example 1.15fr / 1fr on the dashboard) and collapse to one column below lg. Ledger tables scroll horizontally inside their panel with a declared minimum width instead of crushing columns, and their headers stick. Spacing follows a 4px base with 8, 12, 16, 20 and 24px as the working steps; table cells pad 10 to 12px horizontally and 8 to 12px vertically.

## Elevation & Depth

Mostly flat paper. Bordered sheets sit on the paper ground at rest; depth appears only for things that float (popovers, menus, tooltips, dialogs, the mobile sheet), for the reversed plate, and as a hover response on navigable loan cards. Dark-theme shadows are deeper and black-based so lifted sheets still separate from the warm ground.

### Shadow Vocabulary
- **Sheet** (`0 1px 2px rgb(23 32 46 / 0.06), 0 4px 14px -6px rgb(23 32 46 / 0.12)`): the reversed plate at rest and the hover lift on loan cards.
- **Pop** (`0 2px 6px rgb(23 32 46 / 0.08), 0 16px 40px -12px rgb(23 32 46 / 0.28)`): dialogs, popovers, dropdown menus, tooltips and the mobile navigation sheet.
- **Press edge** (`0 1px 0 rgb(0 0 0 / 0.08)`): the single hairline under primary buttons.

### Named Rules
**The Flat Page Rule.** Panels are bordered, not shadowed. A shadow means the thing floats above the page or responds to the pointer.

## Shapes

Small, office-stationery corners: 4px for badges and checkboxes, 6px for buttons, inputs, nav items and tooltips, 8px for panels, dialogs, popovers and the plate. The Verified stamp is a 3px double-ruled box rotated -4 degrees, the system's only deliberate skew. Pills (full radius) are reserved for progress bars, switches, the avatar and the Today chip. Borders are 1px hairlines in rule or rule-2. The perforation is a row of 1.2px dots at 8px pitch.

## Components

### Buttons
Quiet and certain; they press rather than glow.
- **Shape:** gently squared (6px radius); heights 32 / 36 / 44px for sm / md / lg; icon buttons are square.
- **Primary:** teller-stamp blue with white ink (dark ink in dark theme) and a 1px press edge; hover dims to 90%.
- **Secondary:** sheet with a rule-2 border; hover shifts to sheet-2 and a stronger border.
- **Ghost:** ink-2 text, sheet-2 on hover. **Danger:** overdue red. **Link:** stamp-blue text, underline on hover.
- **Press:** every pressable scales to 0.97 on active (160ms, ease-out); colours transition in 150ms. Loading swaps in a spinner and sets aria-busy.

### Badges
- **Style:** 11px semibold on a soft tint of its tone with no border (principal, interest, overdue, stamp), or an outline/neutral variant; 4px radius; a 12px icon leads.
- **State vocabulary:** Paid (principal), Paid late (interest), Part-paid and Overdue (overdue), Upcoming (outline), Projected (dashed outline, ink-3), Active (stamp), Closed (principal), Archived (neutral).

### Panels
- **Corner Style:** 8px. **Background:** sheet. **Border:** 1px rule. **Shadow:** none.
- **Header:** 15px semibold title, optional 13px ink-3 description, actions to the right; 16px padding, 20px from sm.

### Inputs / Fields
- **Style:** sheet ground, rule-2 border, 6px radius, 36px tall, 12px side padding; numeric and money inputs are tabular, money inputs carry a ₹ prefix in ink-3. Selects are native with a chevron.
- **Focus:** border turns stamp with a 3px stamp ring at 20%. Hover darkens the border slightly.
- **Error / Disabled:** aria-invalid turns the border overdue with a 15% overdue ring; disabled drops to 60% opacity.

### Navigation
- **Style:** items on cloth, 36px tall, 6px radius, 18px line icons at 1.75 stroke, 14px cloth-ink-2 text.
- **States:** hover lays a 6% white wash and brightens to cloth-ink; active lays a 10% wash with a faint inset hairline and medium weight. Focus outlines use cream lettering.
- **Mobile:** the cloth sheet slides in from the left (260ms, drawer easing) over a 45% ink scrim.
- **Tabs (on paper):** underline tabs on a rule baseline; the active tab gets a 2px ink underline. **Segmented control:** sheet-2 track with a raised sheet pill for the selected option.

### Overlays
Dialogs are sheets with an 8px radius and Pop shadow, a ruled header and a sheet-2 footer; they enter at 220ms from slightly below and 97% scale. Popovers, menus and tooltips scale in from their trigger origin at 160ms. Tooltips are inverted: ink ground, paper text.

### Reversed Plate
The one cloth figure on the dashboard: navy cloth, cream lettering, 8px radius, Sheet shadow. It carries the display figure, a principal-on-cloth progress bar on a 12% white track, and a ruled footer of two figures (debt-free date, monthly commitment). One per screen.

### Passbook Table (signature)
The ledger and schedule as a passbook page.
- **Ruling:** rows separated by 1px rule hairlines; the last row unruled. Ruling appears only inside ledger tables.
- **Header:** sheet-2 band between rule hairlines, 12px ink-3 sentence-case labels, sticky.
- **Columns:** date, entry, paid, interest (amber), principal (green), running balance (medium weight), paid-to-date, source. Amounts right-aligned in tabular figures.
- **Source mark:** a payment line ends in either the Verified teller stamp (stamp-blue double-ruled box, uppercase 10px bold, rotated -4 degrees) or an Estimated note (11px ink-3 with a dotted underline). Both carry an explanatory tooltip and are focusable. Non-payment ledger events (disbursement, capitalisation) sit on a faint sheet-2 band and read "Ledger".
- **Today perforation:** a full-width row of dotted perforation either side of a pill chip reading "Today · projected below"; it announces that the rows below are projected.
- **Projected rows:** every cell in projection ink, money colours dropped, status shown as a dashed Projected badge.

### Split Bar and Repayment Bar
A 10px bar split principal / interest-fill / fees with sheet hairlines between segments, always followed by a legend listing label, percentage and amount. The repayment bar is a 6px principal-on-rule pill with a progressbar role.

## Do's and Don'ts

### Do:
- **Do** render every amount through the tabular figure treatment, right-aligned in tables.
- **Do** pair every money colour with a word or icon: "Overdue" with a warning icon, "Paid" with a check.
- **Do** show projections in projection ink below a Today perforation, on the same table as the printed history.
- **Do** mark bank-verified lines with the teller stamp and model estimates with the dotted Estimated note.
- **Do** keep figures in definition lists and passbook tables; use the reversed cloth plate once per screen for the headline figure.
- **Do** use rule hairlines and sheet-2 bands for structure before reaching for a shadow.
- **Do** read chart colours from the theme tokens so charts follow light and dark.

### Don't:
- **Don't** build dashboards from floating KPI cards with sparklines.
- **Don't** use glass, backdrop blur or decorative gradient fills; gradients appear only as drawing technique (perforation dots, the loading shimmer).
- **Don't** give the cloth a weave, sheen or texture; it is flat navy.
- **Don't** rule panels like notebook paper; ruling belongs to ledger tables.
- **Don't** use green, amber or red for anything but principal, interest and overdue.
- **Don't** make the dark theme a cool blue-black; keep the ground warm and low-chroma.
- **Don't** use uppercase tracked lettering as a section kicker or eyebrow above a heading.
