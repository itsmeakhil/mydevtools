# Shared desktop foundation

The implementation follows the [approved desktop design system](../../DESIGN.md) and its [research](RESEARCH.md). The theme layer supplies semantic HSL tokens to the existing Radix primitives and Tauri shell. The Juniper palette uses the approved sRGB values. Existing accent preferences use OKLCH-derived action and focus colors while surfaces, status colors and tool families retain their own roles.

## Review in the running app

Run `pnpm dev:desktop` from the repository root. Open **Component showcase** with Ctrl+K on Linux or Cmd+K on macOS. For browser review, run `pnpm --filter @mydevtools/desktop-ui dev:tauri` and visit `/design-preview` on the local server. The production route resolves to the app's missing-page screen. The sample controls use the live shared components and synthetic data.

Use the appearance and accent selectors to switch themes. The specimens include disabled and loading controls, validation, keyboard focus, segmented tabs, scrolling, tool glyphs and anchored and modal overlays. The shell's search opens the actual command palette.

## Rendered captures

| Surface | Runtime and size | Capture |
| --- | --- | --- |
| Shell and shared controls | Linux Tauri / WebKitGTK, 1200 × 780 | [Light](foundation-captures/linux-light.webp) · [Dark](foundation-captures/linux-dark.webp) |
| Named rail and tab overflow | Linux Tauri / WebKitGTK | [690 × 640](foundation-captures/linux-690.webp) · [420 × 360](foundation-captures/linux-420.webp) |
| Keyboard navigation in Open tool | Linux Tauri / WebKitGTK, 690 × 640; Chromium, 1200 × 780 | [Dark](foundation-captures/linux-command.webp) · [Light](foundation-captures/chromium-command-light.webp) |
| Overlays and focus | Linux Tauri / WebKitGTK and Chromium, 1200 × 780 | [Dark modal](foundation-captures/linux-dialog.webp) · [Light dropdown](foundation-captures/chromium-menu-light.webp) |

## Verification

The desktop frontend static export, marketing web build, TypeScript and all 156 desktop Jest suites passed using Node 24. Jest reported 1,399 passing and two skipped tests. ESLint passed for the changed TypeScript files. The full desktop lint run reported 320 errors and 169 warnings compared with 322 errors and 171 warnings at `HEAD`.

Chromium checks covered both themes, runtime accent changes, dropdown and context menu operation, popovers, modal focus return, unique command results, keyboard navigation to a tool with destination focus, and window overflow at 690 and 420 px. The Linux Tauri captures used the existing development binary. A separate Rust check requires Cargo, which was unavailable on this host. The macOS window controls and WKWebView need a Mac for visual verification.

| Representative contrast pair | Light | Dark |
| --- | ---: | ---: |
| Primary text on work surface | 13.21:1 | 13.64:1 |
| Secondary text on overlay | 6.97:1 | 6.99:1 |
| Primary action label on fill | 7.39:1 | 9.95:1 |
| Control border on recessed field | 3.13:1 | 4.14:1 |
| Focus ring on selection | 4.84:1 | 6.97:1 |

Contrast checks on generated values covered 18 alternative presets and all 4,096 three-digit hex colors in both themes. The minimum measured action-label contrast across resting, hover and pressed states was 5.18:1. The minimum focus contrast against selection was 4.68:1.

## Scope decisions

- The sidebar keeps existing category links and pin behavior. Its Personal control opens the existing workspace settings. The dedicated Browse tools destination and catalog filter belong to the dashboard phase, and workspace switching remains tied to the current product behavior.
- The collapsed Linux rail is 60 px wide. macOS retains an 88 px rail to accommodate the native traffic lights.
- Dashboard and tool layouts retain their current markup. Existing shared CSS class names and variants still resolve to the new solid materials so callers can adopt the foundation without layout rewrites.
