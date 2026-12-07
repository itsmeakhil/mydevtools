# MyDevTools final design review

The Juniper workspace holds together across discovery, navigation, editors, and persistent tools. The review fixes focus and ranking defects that were easy to miss on an empty workspace. Linux passed the representative workflows below. This is a visual and interaction review of the running Tauri development build. The packaged release and macOS still need their own sign-off.

The review uses the approved [design system](../../DESIGN.md) and the [Linear and Setapp research](RESEARCH.md). The comparison baseline is the completed tool rollout at `81efb2e2`. Final captures use an isolated profile, synthetic content, and a local HTTP fixture.

## Before and after

| Finding | Refinement | Evidence |
| --- | --- | --- |
| **High · Background tool commands appeared in the launcher.** Email Validator showed API Client actions including Send request. | API Client registers its commands and handles its shortcuts only while active. Notes, Code Snippets, and S3 keyboard listeners also give up control when their tool becomes inactive. S3 ignores keyboard events owned by dialogs, menus, and editable controls. | [Before](review-captures/palette-before.webp) · [After](review-captures/palette-after.webp) |
| **High · Recents overrode an exact tool search.** The term “Files” selected S3 Drive, a description match in Recents. | The launcher ranks all tool destinations together while typing. Pinned and Recent groups remain on the initial screen. Enter opened Files from the exact match. | [Before](review-captures/files-search-before.webp) · [After](review-captures/files-search-after.webp) |
| **High · The first-run tour blocked entry to the library.** Opening a fresh profile required clicking through a large promotional welcome and several setup screens. | The first screen uses a shared dialog with a compact prompt and a direct Skip setup action. The guided flow remains available. Completing it no longer waits on a timed celebration. Continue and Skip setup were exercised in the native app. | [Before](review-captures/welcome-before.webp) · [After](review-captures/welcome-after.webp) · [At minimum size](review-captures/welcome-420.webp) |
| **Medium · A fresh Linux profile opened with Blue.** The native preferences router supplied a different default from the approved Juniper accent. | The router now supplies Juniper for a fresh profile and still uses the stored accent when the user has chosen one. A new profile rendered Juniper in the rebuilt Linux app. | [Before](review-captures/welcome-after.webp) · [Juniper on first run](review-captures/juniper-first-run.webp) |
| **Medium · The active tab's close action was clipped.** The strip scrolled until the label was visible and left the close action outside the visible segment. | The strip measures the whole active tab, including its close button. Inset focus keeps the ring inside the scrolling region. JSON and Email headers now use the same glyphs as the rail and library. | [Before](review-captures/formatter-before.webp) · [After](review-captures/formatter-after.webp) |
| **Medium · Settings looked like an unfinished form.** The profile summary showed a placeholder URL as metadata, and destination focus outlined the full heading row. | The profile summary shows the saved display name and avatar. The URL hint stays inside the edit field. Settings and Help use a text-sized heading focus target. Escape from Edit profile restores focus to the edit button. | [Before](review-captures/profile-before.webp) · [After](review-captures/profile-after.webp) · [Escape focus](review-captures/profile-focus.webp) |
| **Low · The email focus outline could clip against the form edge.** | The field uses the shared inset focus treatment. Invalid input retains its error copy and inactive Validate button. Launcher copy also describes local settings accurately. | [Invalid input](review-captures/email-error.webp) |

## Rendered surface inventory

| Area | Native Linux captures |
| --- | --- |
| Discovery and shell | [Library light](review-captures/dashboard-light.webp) · [Library at 420 × 360](review-captures/dashboard-420.webp) · [Library at 820 × 690](review-captures/dashboard-820.webp) · [Library at 1,440 × 840](review-captures/dashboard-1440.webp) · [Activity](review-captures/activity.webp) |
| Launcher and keyboard | [Minimum-size launcher](review-captures/palette-420.webp) · [Arrow-key selection](review-captures/palette-keyboard.webp) |
| Editors and graph | [JSON Formatter](review-captures/formatter-after.webp) · [JSON Visualizer](review-captures/json-visualizer.webp) · [Code Snippets](review-captures/snippets.webp) |
| Productivity | [Notes](review-captures/notes.webp) · [Tasks](review-captures/tasks.webp) · [Terminal dark](review-captures/terminal.webp) · [Terminal light](review-captures/terminal-light.webp) |
| Security tools | [Password Manager](review-captures/password-manager.webp) · [Environment Manager](review-captures/environment-manager.webp) · [API Keys](review-captures/api-keys.webp) · [Files](review-captures/files.webp) · [Vault prompt](review-captures/vault-disabled.webp) |
| Request, validation, and data | [API Client](review-captures/api-client.webp) · [Pending request](review-captures/api-loading.webp) · [HTTP 503](review-captures/api-error.webp) · [Email bulk upload](review-captures/email-bulk.webp) · [Data Explorer](review-captures/data-explorer.webp) · [S3 Drive](review-captures/s3-drive.webp) |
| Preferences and help | [Profile](review-captures/profile-after.webp) · [Appearance](review-captures/settings-appearance.webp) · [Security](review-captures/settings-security.webp) · [Backup & restore](review-captures/settings-backup.webp) · [Workspace](review-captures/workspace.webp) · [Help](review-captures/help.webp) |
| Guided setup | [Tool selection](review-captures/setup-tools.webp) · [Tour](review-captures/setup-tour.webp) · [Library with curated pins](review-captures/setup-completed.webp) |

The narrow window retained the navigation rail and its tooltips. The library switched between one, two, and three catalog columns. The palette remained scrollable in the minimum window. In the standard window I checked hover disclosure, selection, disabled actions, tooltip positioning, focus return, and the distinct light and dark surfaces. A live loopback request displayed loading and a readable error response. SQLite query results and a successful loopback request were also exercised in the [tool rollout](ROLLOUT.md).

## Design system and accessibility

- Linear's separation of application chrome and local working controls is visible in the shell, toolbars, and panes. The library uses Setapp's recognition-led discovery pattern. The silhouettes, Juniper palette, and compact control sizes remain MyDevTools' own.
- Typography separates titles, working labels, and metadata in both themes. Tool headers align on the same leading inset. Borders do most of the work in editors and lists. Depth remains concentrated in dialogs and menus.
- The catalog keeps enough space for capability descriptions. Tasks, requests, and editors give the working area priority, including in the compact pane layouts. A few older screens still repeat empty-state explanations in both the navigator and detail pane.
- Keyboard checks covered Ctrl+K, Escape, arrow-key selection, Enter navigation, tab overflow, and dialog focus return. The visible focus treatment distinguishes selection and keyboard location. The review did not establish screen-reader or full WCAG conformance.

| Juniper sample | Light | Dark |
| --- | ---: | ---: |
| Body on work surface | 13.21:1 | 13.64:1 |
| Metadata on recessed surface | 5.25:1 | 6.36:1 |
| Text on selected surface | 7.82:1 | 8.42:1 |
| Primary button label | 7.39:1 | 9.95:1 |
| Input edge against recessed surface | 3.13:1 | 4.14:1 |
| Focus ring against selected surface | 4.84:1 | 6.97:1 |

These ratios use the approved sRGB token pairs. They cover representative roles rather than every syntax palette, accent, hover layer, or component.

## Performance and platform

| Check | Result |
| --- | --- |
| Linux x86-64 · Hyprland · WebKitGTK 2.54 | Actual Tauri window exercised at 420 × 360, 820 × 690, 1,200 × 780 and 1,440 × 840, with both appearances represented. The compositor handled native resizing and fullscreen exit. |
| Warm launcher | Five Ctrl+K samples reached a detectable scrim frame in roughly 165–221 ms, with a median of 170 ms. Sampling includes screenshot and command overhead. |
| Relaunch | One development-build restart took roughly 503 ms from process start to compositor mapping. This measures window appearance. Time to interactive and packaged cold launch were outside the measurement. |
| Memory | Summed proportional memory across the app and its WebKit children was roughly 739 MiB on the dashboard after relaunch and 928 MiB after the multi-tool sweep. The Next development server was excluded. Retained editor tabs merit profiling in a packaged build. |
| Native build coverage | The first-run accent check used a rebuilt Linux Tauri development executable with a fresh profile. The wider interaction sweep used the existing Linux executable with the updated frontend. |
| macOS and distribution artifacts | WKWebView, native menus and window controls, packaging, and signing were outside the environment. |

## Verification and debt

- The Linux native build, Tauri frontend export, and TypeScript passed. Jest passed 1,399 tests across 156 suites, with 2 skipped. ESLint returned 315 errors and 168 warnings, matching the pre-review counts with no newly introduced rule findings by file.
- The Linux Rust suite passed 188 tests, with 13 ignored. The preferences test verified the fresh Juniper default and a saved Blue value. Terminal tests expect `nc` to be available and Claude to be absent. The successful rerun supplied OpenBSD netcat and hid the host's Claude binary inside a temporary test namespace.
- The Linux tab strip can still show a dark backing patch on the narrowest window. Navigation remains reachable through the rail and overflow. This needs a WebKitGTK paint investigation.
- The Linux Terminal still presents several macOS-specific shortcut hints. Older tool views also retain some uneven density and inherited shortcut conventions. Live S3, external databases, and external email verification were not exercised.
- The new first-run labels use the existing English fallback in other locales. The guided role and tour screens retain their previous presentation.
- Full accessibility validation still needs a screen reader, high-contrast mode, IME, RTL and scaled-text coverage, and contrast checks for custom accents. No change to the approved design system was required for the refinements above.
