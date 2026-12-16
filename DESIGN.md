# SCH library design system

## Direction and sources

Refine the existing blue study interface into a quiet, legible library. Question solving is Impeccable **Operate** mode; theory reading is **Read** mode. Precision, familiar controls, long-form readability and restrained emphasis take priority.

Requested source skills, read on 2026-12-03:
- UI UX Pro Max: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
- Impeccable: https://github.com/pbakaus/impeccable (skill 4.13.1, engine 0.1.35)
- Vercel Web Interface Guidelines: https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines (bundled snapshot 434b7f91364665f2f733b310ec54809bf8f37937)

UI UX Pro Max design-system searches `medical education study reading` and the narrower retry `education learning dashboard` returned marketing/children's products. Those layouts, palettes and fonts are not accepted as app-specific matches. Its documented accessibility, interaction, typography and responsive defaults are the foundation. Impeccable's existing-interface Operate/Read and polish playbooks guide the refinement. Rendered mobile/desktop checks and the Vercel checklist validate the implementation.

## Shared tokens

Handwriting review, 2026-12-16. UI UX Pro Max (2201485) informed touch sizes, Impeccable (637e3ad) guided tablet and phone layouts, and Vercel (18e8440, checklist 434b7f9) informed accessible names, focus visibility and keyboard handling. The sheet uses an adjustable toolbar, a separate settings panel, pen and highlighter presets, direct line drawing, a distraction-free view and unobstructed note space. See the [Goodnotes preset guide](https://support.goodnotes.com/hc/en-us/articles/7353743265039-Add-and-manage-writing-tool-color-presets), [Flexcil pen toolbar](https://support.flexcil.com/hc/en-us/articles/8164459936537-Pen-toolbar) and [Samsung Notes handwriting guide](https://www.samsung.com/us/support/answer/ANS10003634/).

- Light: paper `#f5f6f8`, surface `#ffffff`, ink `#202b3d`, secondary ink `#596579`, line `#d9dfe8`, blue `#2559b8`.
- Dark: paper `#111820`, surface `#19222e`, ink `#edf1f7`, secondary ink `#a6b3c6`, line `#354356`, blue `#92b6ff`. Saturated action fill remains separately contrast-safe.
- Semantic success and error have their own foreground/background pairs and visible text labels. Answer colors never carry meaning alone.
- One self-hosted Korean-capable Pretendard variable family. Body/choices 1rem; question 1.125rem; page title 1.5rem; metadata 0.8125rem. Body line height 1.7. No remote font dependency.
- Spacing rhythm: 4, 8, 12, 16, 24, 32 px. Related controls stay grouped. Major groups are separated with space and headings.
- Card radius 16px; controls 8px; no decorative shadows. Full-border or tint states rather than one-sided card stripes.
- Authored SVG icons use a 24px view box, 1.75px rounded strokes and `currentColor`. Hide decorative icons from assistive technology.

## Study screen

Compact header with SCH library, question/theory navigation, update notification and menu control. Subject and actual completion are visible without opening settings. Questions use a centered reading column with consistent choice spacing and 44px or larger touch controls. Preserve the translucent blue completion fill on subject controls. Source material is progressively disclosed. Show keyboard hints only where keyboard interaction is useful.

The collapsible study menu groups subject selection, labeled range fields, collections and filters. A separate Settings button opens study tools, installation, updates, account and backup controls. Study and Settings are mutually exclusive panels with independent header buttons, Escape-to-close and focus return. Settings never reopen automatically or sync between devices. On phones, the subject selector replaces the long tab strip. The menu is never a permanently tall sticky region.

## Theory screen

Same header, font and colors. Desktop has a restrained chapter sidebar and reading column. Mobile switches between chapter list and article with an explicit control and preserves the return-to-question link. Long tables scroll within their own labeled region; the page must not overflow. Loading, no-match and offline errors include a recovery action.

## Interaction and accessibility

Native controls and semantic links; visible labels; visible focus ring with scroll clearance; keyboard access to images, modal focus management, safe-area padding, reduced-motion support and tabular numeric counters. Use 44px targets, 16px mobile inputs, body/secondary text contrast at least 4.5:1. Reserve image dimensions and use content visibility for long question lists. No forced animation or external asset on the critical path.

## Persistence boundary

Sync subject, chapter, year, year mode, grade, sort, list/single view, collection/filter, search, answer reveal, highlight color and per-subject position. Merge each setting independently. Do not sync expanded menus, open dialogs, in-progress answer selections, secrets or device layout. Old installs must still read existing storage keys and caches.

Floating answers (updated 2026-12-09): a default-on compact, opaque answer dock appears for the long question currently being read. Each compact choice shows its number and up to two lines of original text, with a reviewed image thumbnail when applicable. Full choices open inside a bounded panel. Separate image zoom controls never select or grade; common question diagrams open on demand in the dock. Explicit submit protects against accidental grading. While reading a revealed explanation, choices scrolled above the viewport return as a read-only reference, including correct answer and actual selection labels. At 1200px and above, preserve the reading width and reserve a right-hand column with full choices; narrower windows use the bounded bottom panel. Do not carry answer labels into retries or blind review. The enabled setting syncs; open/closed state and draft selections remain local. Rationale, source review and official UI references: [floating-answers.md](docs/floating-answers.md).
