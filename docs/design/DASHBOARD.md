# Dashboard redesign review

The Tool library is ready for review in the Linux development app on `/dashboard`. It uses the shared shell and Juniper theme from the [approved design system](../../DESIGN.md).

## Before and after

The before and after Linux captures use the same isolated development profile with existing pins and tool history. The 1440 px native capture uses the desktop's available window height. The full 1440 × 900 viewport was also rendered in Chromium.

| View | Light | Dark |
| --- | --- | --- |
| Before, Tauri 1280 × 800 | [Before](dashboard-captures/before-light.webp) | [Before](dashboard-captures/before-dark.webp) |
| After, Tauri 1280 × 800 | [After](dashboard-captures/after-light-1280.webp) | [After](dashboard-captures/after-dark-1280.webp) |
| After, Tauri 1024 × 768 | [After](dashboard-captures/after-light-1024.webp) | [After](dashboard-captures/after-dark-1024.webp) |
| After, Tauri 1440 × 848 | [After](dashboard-captures/after-light-1440.webp) | [After](dashboard-captures/after-dark-1440.webp) |
| After, Chromium 1440 × 900 | [After](dashboard-captures/browser-1440-light.webp) | [After](dashboard-captures/browser-1440-dark.webp) |

[Keyboard selection in Filter tools](dashboard-captures/after-dark-filter.webp)

## Comparison

- The implementation carries over Concept B's quiet chrome, aligned headings, compact category controls, and six tool icon families. It uses the existing tool history for three expandable rows, alongside pinned shortcuts, and gives the existing Popular tools collection the first catalog row. Concept B's sample document names were illustrative. The application records tool visits, so the rows show tool names and actual visit times. [Concept B in light](concept-captures/b-light-1440.webp) · [Concept B in dark](concept-captures/b-dark-1440.webp)
- Linear's desktop screenshots inform the shared leading inset, low-contrast section seams, and placement of controls near their content. The first pass put the pinned grid and recent list eight pixels out of alignment at 1280 px. The refinement aligns their lower edges, lightens the persistent pin mark, and gives the Data Explorer card a shorter capability line. [Linear 2024 redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) · [Linear refresh](https://linear.app/now/behind-the-latest-design-refresh) · [Desktop alignment image](https://webassets.linear.app/images/ornj730p/production/88c9e424655d613e5ccd5e260b7cc1a692d3c068-2352x2808.png)
- Setapp's Favorites, Collections, and app catalog use distinct formats and make tools recognizable before opening them. MyDevTools uses the same principle with compact pinned tiles, operational recent rows, and a larger capability grid. Inline filtering keeps the field and personal shortcuts in place. The app-wide Open tool shortcut remains Cmd+K on macOS and Ctrl+K on Linux. The dashboard filter also accepts `/` when focus is outside an editable control. [Setapp discovery guide](https://support.setapp.com/hc/en-us/articles/213587729-Discover-Setapp-apps) · [Setapp tips](https://setapp.com/how-to/5-tips-to-get-started-with-setapp) · [Favorites](https://cdn.setapp.com/blog/images/setapp-favorites.gif) · [Collections](https://support.setapp.com/hc/article_attachments/31923126556060) · [Search](https://support.setapp.com/hc/article_attachments/31928271988636)

## Verification

I visually inspected the rendered Tauri and Chromium layouts in both appearances. Browser checks covered viewport overflow down to 420 × 360, pin ordering and removal, context-menu unpinning, recent history expansion, category filtering, the results count, the empty state, arrow-key selection, Enter, Escape, and the sidebar Browse tools destination. TypeScript, scoped ESLint, the 156 desktop Jest suites, and the Tauri frontend export passed. Native visual review used Linux WebKitGTK.
