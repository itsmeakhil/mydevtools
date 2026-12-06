# MyDevTools desktop design system

**Direction proposed for approval** · 6 December 2026 · Dashboard concept B

This document specifies the target design for the Linux and macOS desktop app. Use the [concept comparison](docs/design/CONCEPTS.md) for the decision and [research](docs/design/RESEARCH.md) for source and audit evidence. The [desktop implementation notes](apps/desktop-ui/DESIGN.md) describe the shipping components during the transition. Production adoption follows design approval.

## 1. Philosophy and art direction

MyDevTools is a local workbench. Users should be able to open a known tool immediately, recognize an unfamiliar one by the job it does, and work in it for hours. The interface uses a continuous, low-chroma shell, precise typography and compact controls. Its signature is the juniper accent, original tool symbols and small glimpses of real developer artifacts such as a JSON tree or a request/response pair.

- **Linear guides the whole application.** Use stable alignment, a quiet sidebar, compact tabs, consistent action placement and deliberate density. A tool's data and active task get the strongest emphasis.
- **Setapp guides discovery.** Give tool browsing recognizable symbols, capability-led copy and occasional, useful previews. Use the same type, surfaces, spacing and control states as the workbench.
- **MyDevTools supplies the content and identity.** Tools open directly, metadata and samples ship locally, and workspace, vault and platform behavior stay recognizable. Use the existing wordmark as a brand asset. The prototypes pair the name with an exploratory bracket mark.

Evidence for chrome, density and appearance comes from L2–L5. Tool cards and capability-led browsing draw on S6–S9. Decisions about responsive panes, search roles and vault state address audit findings A1–A7. [Research evidence](docs/design/RESEARCH.md)

## 2. Semantic color

Use the following sRGB values as the reference output. Declare them in the theme layer only. Components consume semantic roles through the existing theme and utility system. Define each appearance independently and preserve the relationships between roles.

| Role | Light | Dark | Use |
| --- | --- | --- | --- |
| `surface-chrome` | `#E9EDE8` | `#191D1C` | Sidebar, app tab strip, status strip |
| `surface-work` | `#F6F8F4` | `#202523` | Main pane, workspaces, document background |
| `surface-recess` | `#EDF1EB` | `#1B201E` | Editor well, inline filter, grouped recents |
| `surface-tile` | `#FCFDFB` | `#252B28` | Discovery tiles, raised inline surfaces |
| `surface-overlay` | `#FFFFFF` | `#2A322E` | Dropdown, command palette, dialog |
| `text-primary` | `#222E27` | `#EDF1EE` | Labels, titles, values, document chrome |
| `text-secondary` | `#4E5D53` | `#B3C0B8` | Descriptions and passive nav items |
| `text-tertiary` | `#57675D` | `#96A49C` | Metadata and placeholders on base surfaces |
| `text-disabled` | `#77847B` | `#7B8A80` | Inactive affordances only |
| `border-subtle` | `#D4DDD5` | `#363E39` | Dividers, card boundary, shell seams |
| `border-control` | `#7C8B81` | `#748379` | Input boundaries where the edge is the control cue |
| `state-hover` | `#E6EEE7` | `#303A35` | Hover fill on interactive rows and ghost controls |
| `state-pressed` | `#DCE8DE` | `#36433B` | Pointer or keyboard press feedback |
| `state-selected` | `#DBEADE` | `#34483D` | Current nav, selected row and selected filter |
| `text-selected` | `#214C36` | `#DDF3E4` | Text on selected surfaces |
| `action-primary` | `#276044` | `#A7DCBC` | Active action, link, current icon where appropriate |
| `action-hover` | `#1D5137` | `#B8E5C9` | Primary button hover |
| `action-pressed` | `#17462E` | `#91CCA9` | Primary button press |
| `text-on-action` | `#FFFFFF` | `#15291E` | Primary button label and icon |
| `focus-ring` | `#316E51` | `#B2E5C7` | Keyboard focus ring, input caret role uses action |
| `scrim` | `rgb(41 53 44 / 38%)` | `rgb(11 18 14 / 62%)` | Modal backdrop only |

| Status role | Light ink / fill | Dark ink / fill | Usage |
| --- | --- | --- | --- |
| `success` | `#1D6546 / #E0F0E4` | `#A5DCB7 / #2A4134` | Saved, connected, valid |
| `warning` | `#714A16 / #F6ECD7` | `#F2D59B / #443822` | Needs attention, recoverability warning |
| `error` | `#963E34 / #F8E7E2` | `#F1BBB0 / #4A332F` | Failed, invalid, destructive confirmation |
| `info` | `#32567B / #E7EEF6` | `#B8D7F2 / #303F50` | Informational hints or status |

Treat OKLCH as an authoring space for accent adjustments and tonal derivation. Normalize out-of-gamut colors to sRGB, and test the resulting text/fill and ring/surface pairs. Ship literal sRGB fallbacks from the theme layer. This keeps older macOS WebKit and Linux WebKitGTK from depending on in-browser OKLCH interpolation or color mixing. Custom accent preferences can replace the action family only when the label, state and focus pairs pass the defined contrast floor. Preserve semantic status and tool-family identities independently. The Settings appearance choice controls UI and editor palettes, with independent valid syntax tokens for comments, strings, numbers, keys, operators, errors and selections.

## 3. Surface hierarchy

| Plane | Treatment | Examples |
| --- | --- | --- |
| Frame | `surface-chrome`, zero elevation, one seam where ownership changes | App navigation and top strip |
| Work | `surface-work`, zero elevation | Dashboard, tasks, tool workspace |
| Recess | `surface-recess`, fill and optional 1 px boundary | Editors, empty wells, grouped results |
| Tile | `surface-tile`, 1 px outline, zero shadow | Browse tool cards |
| Overlay | `surface-overlay`, soft offset shadow, a subtle edge where necessary | Menus, popovers, palette, modal |

Use a short overlay shadow such as `0 6px 20px rgb(5 10 7 / 26%)` in dark and `0 6px 20px rgb(34 51 39 / 12%)` in light. A palette or modal can use `0 14px 40px` with 42% dark or 18% light opacity. Work surfaces and chrome stay optically attached to the window. A modal's scrim is separate from its elevation.

## 4. Typography

Bundle Inter Variable for UI with system sans fallback. Use system monospace or the bundled editor monospace without network font requests. Inter is used throughout the prototypes. All sizes below are nominal CSS pixels at a 16 px root. Use scalable application tokens and keep zoom and OS scaling effective.

| Role | Size / line height | Weight | Usage |
| --- | --- | --- | --- |
| Page title | 30 / 38 | 620 | Dashboard or Settings once per view, tracking −0.035 em |
| Tool title | 16 / 22 | 620 | Current tool or document, tracking −0.018 em |
| Section title | 16 / 22 | 620 | Groups such as Continue working |
| UI body | 13 / 20 | 400 | Detail copy, labels and ordinary rows |
| Interactive title | 13 / 20 | 560–610 | Tabs, buttons and tool names |
| Compact copy | 12 / 17 | 400–560 | Tile capabilities, filter labels and group labels |
| Metadata | 11 / 16 | 400–500 | Shortcuts and tertiary timestamps |
| Editor and data | 13 / 20 | 400 | Code, terminal and payloads; tabular numbers where aligned |

Use sentence case. Align glyphs to the text line, and distinguish title, context and metadata through size or weight as well as tone. Keep documentation and modal prose around 55–70 characters per line where space permits.

## 5. Spacing

Base scale in CSS px: **4, 8, 12, 16, 20, 24, 32, 40, 48, 64**. Allow 1–2 px for edges and optical adjustment, and 6–10 px for compact control gaps. Use 8 px between related controls, 12 px inside discovery tiles, 24–32 px between dashboard regions, and 16 px inside regular dialogs. A row is 32–36 px by default. A 28 px row is reserved for high-density data or menus with nearby labels. Let rows expand for localization and scaled text.

## 6. Layout and alignment

The shell consists of an edge-attached 220 px sidebar, a 48 px application strip, and a flexible main pane. Separate app tabs, tool location and tool actions. Align local controls to the work they change. Use a common leading inset for page title, filters, section headers and content. Dashboard uses 32 px side padding, 24 px in a split window, 16–20 px by the rail, and a maximum content area of about 1,200 px including padding. Data-heavy workbenches can use the full width. Use logical properties, and reverse leading/trailing alignment and directional navigation cues in RTL.

## 7. Borders and corners

Edges use 1 CSS px. Use `border-subtle` at pane seams, between dense rows, or around discrete tiles. Use `border-control` when the edge identifies an input. Prefer a single seam to two neighboring borders. Small buttons, tabs and inputs use 6 px radius, 8 px for grouped controls, 10 px for tiles, and 12 px for menus and dialogs. Radius can double to 16 px on a large modal where geometry warrants it. A pill is reserved for a discrete compact status or value marker.

## 8. Icons and tool identity

Draw shell icons from a coherent 24-unit grid, with 1.65-unit strokes, aligned optical centers and 16 px rendered size. Render standalone actions at 18 px within a 32 px target. Avoid recognizable marks from other editors. Draw the 36 px discovery symbol with a 22 px glyph on an 8 px corner well. Use a line silhouette that reads at rail size, then pair it with a family well in discovery. Six example families share hue roles while retaining individually recognizable silhouettes.

| Family / examples | Light ink / well | Dark ink / well |
| --- | --- | --- |
| Code · braces, graph, snippets | `#24563E / #D9EBDF` | `#A7DEBF / #30473D` |
| Request · opposing arrows, envelope | `#334F79 / #E1E9F6` | `#B8CCF2 / #343E52` |
| Writing · lined page, checklist | `#6B471E / #F4E8D4` | `#EFD1A2 / #4A4031` |
| System · terminal prompt | `#50476D / #ECE7F4` | `#DBD7F1 / #3F3C4E` |
| Data · database stack, bucket | `#415729 / #E7EED8` | `#C9DCA5 / #3D4832` |
| Vault · lock, key, secure folder | `#743D33 / #F3E4DF` | `#ECC2B3 / #4D3934` |

An icon that repeats a label is decorative. Standalone icon controls need a spoken name and a tooltip. Use familiar shapes for base actions. Let symbol geometry and accurate capability copy carry recognition without color.

## 9. Buttons and controls

| Control | Geometry | Rule |
| --- | --- | --- |
| Primary | 32–36 px high, 12 px horizontal padding, 6 px radius | Filled action with one default per local group, such as Send or Format |
| Secondary | Same geometry, subtle or control border as needed | Actions such as Import or New collection |
| Ghost | 32 px high, transparent default, tonal hover | Common toolbar utilities, including an optional icon |
| Icon button | 32 × 32 default, 24 × 24 minimum, 16–18 px glyph | Name and tooltip, visible keyboard focus |
| Text input / select | 32–36 px, 10 px inset, 6 px corner | Persistent label or clearly named filter. Placeholder gives a sample or hint |
| Segmented control | 30–32 px height, 2 px internal inset | Mutually exclusive nearby view choices with a selected fill and accessible state |

Use verbs for actions. Place related controls together, place a destructive action apart from routine confirmation, and preserve button width during async operations. Use native button/input semantics or equivalent shared primitives.

## 10. Search and command interfaces

**Open tool** is app-wide and opens with Cmd/Ctrl+K or a visible header control. Use a 520–560 px centered modal with a 48–52 px field and a scrollable list. Each result is a 36–42 px row with an icon, name, and one useful category or shortcut. Deduplicate by route and mark pinned or recent state on the result. Arrow keys move the active result, Enter opens it, and Escape dismisses and restores focus to the invoking control. When a selection opens a different view, move focus to its heading or first task-relevant element.

**Filter tools** is a 32 px field near Browse tools. It narrows the catalog in place, combines with the selected category, and keeps focus in the field. Announce result count without moving focus. Both surfaces share localized names, capabilities, categories and predictable task aliases. Score exact title, prefix, then other keyword matches. Use a dedicated shortcut only when it is scoped to the right surface and free of platform or editor conflicts.

## 11. Navigation and sidebar

Start with the wordmark and workspace switcher, then Dashboard and Browse tools, followed by per-workspace pins. Put appearance/settings and workspace status in a stable footer. Use 34 px rows with 16 px icons and 8–10 px gaps. Give the current destination a tonal fill, semibold text and `aria-current`. Keep a visible active title in the app tabs and make an overflow control discoverable when tabs exceed the strip. Scope workspace state and tab restoration to the active workspace. Persist pins with clear Pin/Unpin labels.

Below the expanded sidebar's usable range, retain a 60 px icon rail with accessible names and focus-accessible tooltips. Preserve a directly reachable catalog and command launcher. Menu or rail destinations keep their placement when pin collections are empty.

## 12. Dashboard and discovery

Open to **Tool library**. Show a compact **Continue working** strip of up to three locally recent items with title, tool and an optional timestamp. Hide the strip when empty. Follow with **Browse tools**, the in-place filter and category controls. Keep the catalog reachable from the sidebar and in the initial viewport at standard desktop sizes. The initial ordering can be curated when its purpose is clear. Pins remain part of the full catalog and get a small persistent mark.

Tool titles identify the tool. Capability lines explain the job in one sentence. Open directly on card activation. Offer optional example output when the user needs to understand a distinction such as formatter versus visualizer. Use bundled synthetic content for helpful task previews, never private project data.

## 13. Cards, lists and grids

Discovery uses an 85–96 px tile with 12 px padding, 8–12 px gap and an 8–10 px corner radius. Put the symbol, title and short capability on one shared reading axis. The card's main button fills the tile and a sibling pin button has its own focus stop. Use one, two or three columns based on space. Target a 240 px minimum card inline size, with smaller layouts merging to a list or one column. Let card height grow for copy. Keep 32–40 px rows for recents, connections and operational lists. Use a 1 px separator only when it helps users track rows or columns. Align numeric table values at the decimal/right edge and keep header/column names legible under resizing.

## 14. Editors, toolbars and splits

Use solid editor backgrounds, a 13/20 mono role and distinct syntax and selection colors for each appearance. For JSON, keep input and output labels adjacent to their panes. In API Client keep Method, URL and Send on the same leading action line when they fit. Below that, show Request/Response as explicit views if they cannot coexist. A tool toolbar is 40–44 px with 8 px grouping gaps. Document or tool location leads, primary action stays visible, and lower-frequency actions move into a labeled overflow menu.

Use one 1 px split seam with a resize hit region of 8 px or wider centered on it. Provide keyboard resizing or an equivalent control with collapse/reset. Start with a 240 px list pane and a 360 px detail pane when available. Let working panes use available width, local scroll and user-adjusted proportions. Keep scroll and editor state when switching tabs or collapsing a panel.

## 15. Menus, popovers and dialogs

Anchor menus to their trigger with a 4–8 px gap. Menu items are 30–34 px high with 12 px inline padding and a consistent icon column. Use a checkmark plus selected treatment for persistent choices, and show shortcuts in a trailing right-aligned column where useful. Use popovers for short contextual controls, menus for commands, and modal dialogs for interruptions that require protected focus or confirmation. Use about 360–480 px width for a confirmation dialog, 520 px for a form, with 16–24 px padding. Overlay placement flips or clamps to the window and avoids clipping under scroll boundaries. Trap focus only for modal content, restore focus on close, and provide a clear way to cancel.

## 16. Interactive states

| State | Visual and behavioral contract |
| --- | --- |
| Hover | Use `state-hover` over the actual hit region. A pin control may gain emphasis but stays reachable via focus and a named control. |
| Focus | Draw a 2 px `focus-ring` with 2 px offset or an equivalent inset when space is constrained. Ensure the ring is visible on chrome, work and selected fills. Keep focus and selection perceptually distinct. |
| Pressed | Use `state-pressed` or `action-pressed`, without moving the hit target. Reflect toggled state separately with `aria-pressed`. |
| Selected/current | Use the selection fill and `text-selected`, plus a check, persistent icon or accessible state where appropriate. Use `aria-current`, `aria-selected` or `aria-pressed` according to semantics. |
| Disabled | Lower emphasis with disabled role, use native disabled semantics where appropriate, and give an adjacent explanation when progression depends on a requirement. Avoid hover/press reactions. |
| Loading action | Keep button geometry and its accessible name stable. Add a small progress indicator and `aria-busy` or an appropriate status. Prevent a duplicated mutation. |

## 17. Empty, loading, error and success

- **Empty** gives the reason and the next action where the user can take it. A first-use vault action says **Create vault**, a locked vault says **Unlock vault**, and an unlocked empty password list offers **Add password**. A no-match results state offers clearing filters or changing the query.
- **Loading** reserves the actual pane, row or card geometry. Use a restrained static skeleton or indeterminate indicator and announce the state. An open editor retains its content during background work.
- **Error** appears next to the relevant field or workspace region, states the issue and provides a recovery such as Retry. Reserve dialogs for blocked or destructive decisions. Include text and iconography independent of hue.
- **Success** shows a short inline state or a non-blocking notification when confirmation is otherwise ambiguous. Retain the new result and allow assistive technology to read it without stealing focus.

## 18. Motion

Color and opacity responses take 100–140 ms, menus and popovers 140–180 ms, and pane collapse 160–200 ms with ease-out. Keep any local positional adjustment below 8 px and tied to the anchor or hierarchy. Keep work ready to use throughout navigation. Honor reduced motion with immediate state changes or brief opacity changes, and reduced transparency with solid planes. Under repeated edits or rapid tab changes, update the active state without queuing animations.

## 19. Desktop resizing

Use these as initial CSS-pixel checkpoints. Reflow editors and toolbars using their **available content width**.

| Window or pane | Expected behavior |
| --- | --- |
| 1,440 × 900 and larger | Expanded sidebar, up to three discovery columns. Workbench can show list, detail and inspector where useful. |
| 1,200 × 780 | Expanded sidebar with three catalog columns when cards fit. Tasks and API adapt independently to their remaining width. |
| Around 1,020 px window | Consider two catalog columns and a narrower expanded sidebar. |
| Around 820 px window | Switch to the named icon rail. Toolbar shows primary and frequent actions with a reachable overflow. |
| 690 × 640 tiled window | Keep category chips wrapped and browse filter operable. Prefer one active detail view for pane widths below about 640 px, with a visible switch. |
| 420 × 360 Linux minimum | One-column catalog, application strip still reachable, no whole-window horizontal scroll. Editors and tables may scroll locally. Verify that overlays scroll within the available height. |

Use a list or explicitly switchable status view when Tasks columns cannot fit their intended measure. Preserve horizontal scroll only where the content itself benefits, such as dense data. Test longest supported labels and scaled text before selecting production breakpoints.

## 20. Linux and macOS conventions

Use shared tokens and interaction rules on both platforms. On **macOS**, keep native traffic lights, window menu and system shortcuts, respect safe title-bar insets and use drag regions on clear background only. Show Cmd-based shortcut hints and avoid overriding native editor bindings. On **Linux**, respect compositor-managed windows, offer Ctrl-based shortcut hints, support tiling and scale changes, and use the compositor or toolkit for window controls. Keep chrome solid and low-cost by default on both. Native menus, file dialogs, notifications and clipboard behaviors stay platform owned. Test WebKitGTK and WKWebView separately before release.

## 21. Accessibility

Aim for WCAG 2.2 AA in UI content. Require 4.5:1 for normal text, 3:1 for large text, and 3:1 for meaningful visual boundaries and focus against their adjacent colors. Record representative foreground/background pairs for both themes and custom accents. Ensure 24 × 24 CSS px minimum pointer targets where required, with 32 px or greater as the desktop default. Use native or correctly named controls, keyboard operation, visible focus, logical order and clear name/role/value. Keep zero horizontal page overflow at 200% text/zoom wherever possible, while preserving meaningful local scroll. Verify RTL, long translations, reduced motion, reduced transparency, high-contrast preferences, screen readers and editor-specific keys.

## 22. Prohibited patterns

- Marketing-style greeting heroes, KPI summaries with no decision attached, decorative eyebrows, and visual badges with no meaning.
- Independent visual themes per tool, template gradients or glows, floating or blurred chrome used as decoration, and repeated nested bordered cards.
- Unqualified raw colors in feature code, use of hue as the sole indicator of meaning, and accent-tint saturation across passive chrome.
- Recognition based solely on color, icon-only access without labels/tooltips, focus hidden by clipping, or actions reachable only with a pointer.
- Generic rounded wrappers around every editor, decorative motion or staggered first paint, unnecessary modal detours, and micro-copy that repeats a visible label.
- Proprietary reference assets or exact replica treatments. App artwork must be original, owned, or appropriately licensed, and available offline.
