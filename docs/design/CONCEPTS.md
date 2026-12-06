# MyDevTools dashboard concepts

6 December 2026 · For review

**Recommend B, Tool library.** It gives MyDevTools the quiet, consistent workbench described in the Linear research while making tools easier to recognize and choose. It keeps catalog access high in the window, even when there is recent work to resume. A supplies the model for dense lists inside tools. C shows where a carefully chosen, real-looking preview could help discovery when there's sufficient room.

## Try the prototypes

[A · Tool index](prototypes/index.html?concept=a) · [B · Tool library](prototypes/index.html?concept=b) · [C · Workflow shelf](prototypes/index.html?concept=c)

Open the page in a local browser. The appearance button toggles light and dark. **Appearance** in the sidebar also lets you switch concepts. Try **Open tool** with Cmd/Ctrl+K, a task query such as `browse redis`, or the catalog's **Filter tools** field and category controls. Opening a tool displays a sample view in the prototype. Pinning and tab switching use sample state for the current page session.

If your viewer renders the HTML source or restricts local fonts, serve the repository root with `python -m http.server 8765 --bind 127.0.0.1` and open [the prototype in that browser](http://127.0.0.1:8765/docs/design/prototypes/index.html?concept=b). The prototypes use the repository's bundled font and original, code-drawn symbols. All examples are fictional.

## A. Tool index

![Concept A in dark mode at 1,200 × 780. A text-first tool index with dense rows and category labels.](concept-captures/a-dark-1200.webp)

One-line recents and flat, 41 px catalog rows put the emphasis on quickly finding a known tool. At desktop width, the name, purpose and category align in separate columns. At tiled width, the category column steps out and the tool descriptions retain their place. This is the closest concept to Linear's working lists, with useful density and less distinction between individual tools.

## B. Tool library

![Concept B in dark mode at 1,200 × 780. A quiet workspace with a compact recent row and a grid of distinct tool symbols.](concept-captures/b-dark-1200.webp)

A compact return strip separates recent work from the catalog. Familiar symbols gain just enough weight in restrained, category-independent color wells to make individual tools recognizable. Each tile gives a name and the job it does, with the same typography, borders and input states as the shell. The initial 1,200 px viewport shows twelve complete entries and exposes all category controls.

## C. Workflow shelf

![Concept C in dark mode at 1,200 × 780. Two task previews with example JSON and HTTP output above the tool catalog.](concept-captures/c-dark-1200.webp)

The first discovery emphasis is on tasks, demonstrated with synthetic JSON and HTTP artifacts. Larger symbols carry that visual character into the catalog. The work previews help explain the difference between formatting a payload and inspecting a response. The same panels move the catalog down significantly, especially at tiled width. Their value is strongest as an optional or contextual introduction.

## Side-by-side assessment

| Criterion | A · Tool index | B · Tool library | C · Workflow shelf |
| --- | --- | --- | --- |
| Visual quality | Hairlines and aligned columns create the cleanest data-like rhythm. The full-width list reads as a utility index. | Repeated tile geometry gives the catalog a clear rhythm. Quiet tool wells add color without dominating the chrome. | The two previews create the strongest visual focal point, with genuine sample output supplying the detail. |
| Usability | Fast comparison of known names and categories. Similar silhouettes take more reading when the user is exploring. | Good scanning by name, capability or glyph. Recents, filters and direct open support both repeat and first-time use. | Best initial explanation for the two featured jobs. These jobs take attention and space from the broad catalog. |
| Information density | 12 complete entries at 1,200 × 780 and 8 at 690 × 640. | 12 at 1,200 × 780 and 6 at 690 × 640. At wide sizes, the grids fit as many complete entries as A in this dataset. | 6 at 1,200 × 780. At 690 × 640, the first catalog row starts in the viewport below the previews. |
| Individuality | The brand and original glyphs do most of the work. Familiar index geometry leaves little opportunity to distinguish the experience. | Original tool silhouettes, a juniper accent and local sample content offer recognizable character at everyday density. | Most distinctive first impression. Meaning depends on the quality and relevance of editorial examples. |
| Consistency | Closest to the quiet row language in editors and operational lists. | Discovery has a distinct presentation while preserving the workbench's hierarchy and component roles. | The same shell keeps it related, but larger icons and saturated preview surfaces need tight limits. |
| Extensibility | Easy to add tools, locale strings and new categories. | Cards, category filters and a narrow list/grid can grow alongside the catalog. Requires a small, maintained symbol family. | A catalog can expand cleanly. Maintaining representative previews adds a content and review cost for each workflow. |

Counts are complete catalog entries in the initial viewport of the 14-entry fixture, with the same result in both appearances. At 1,440 × 900 the counts are 14, 14 and 9 respectively. At 420 × 360 the shell remains operable and catalog content scrolls. The counts measure visibility and do not measure speed or learnability.

## Capture matrix

| Concept | 1,440 × 900 | 1,200 × 780 | 690 × 640 |
| --- | --- | --- | --- |
| A | [Dark](concept-captures/a-dark-1440.webp) · [Light](concept-captures/a-light-1440.webp) | [Dark](concept-captures/a-dark-1200.webp) · [Light](concept-captures/a-light-1200.webp) | [Dark](concept-captures/a-dark-690.webp) · [Light](concept-captures/a-light-690.webp) |
| B | [Dark](concept-captures/b-dark-1440.webp) · [Light](concept-captures/b-light-1440.webp) | [Dark](concept-captures/b-dark-1200.webp) · [Light](concept-captures/b-light-1200.webp) | [Dark](concept-captures/b-dark-690.webp) · [Light](concept-captures/b-light-690.webp) |
| C | [Dark](concept-captures/c-dark-1440.webp) · [Light](concept-captures/c-light-1440.webp) | [Dark](concept-captures/c-dark-1200.webp) · [Light](concept-captures/c-light-1200.webp) | [Dark](concept-captures/c-dark-690.webp) · [Light](concept-captures/c-light-690.webp) |

Captured and visually inspected in Chromium at 1×. Smoke tests covered theme switching, category and text filtering, pinning, tab overflow, and command palette search, arrow selection, opening, cancellation and focus return. These are browser prototypes. A native WebKitGTK/WKWebView review, screen reader checks and larger real catalogs remain part of the production acceptance work. [Command palette keyboard selection](concept-captures/b-command-dark.webp)

The [root design specification](../../DESIGN.md) carries the recommended treatment into workbenches, settings and overlays. Linear's L2–L5 evidence informs shell and control behavior. Setapp's S6–S9 evidence informs capability-led presentation and the narrow role for previews. The incumbent problems and their reference IDs are in the [research log](RESEARCH.md).
