# Tool interface rollout

The tool interfaces use the approved dashboard's typography, Juniper appearance, and application shell. The rollout implements the patterns in [DESIGN.md](../../DESIGN.md), including its rules for utility headers, split panes, data rows, and vault states.

| Batch | Routes and patterns |
| --- | --- |
| Utilities and editors | JSON Formatter and Validator share a resizable text/tree workspace with labeled compact views and an overflow for secondary actions. JSON Visualizer places the source beside the graph and uses the same semantic colors for values and search matches. Email Validator uses a left-aligned form with field-level feedback and a separate bulk-upload view. |
| Persistent workspaces | Notes, Code Snippets, Tasks, Terminal, Password Manager, Environment Manager, API Keys, and Files share list surfaces, selection states, and editor or detail pane treatment. Tasks switches from columns to status tabs as the content pane narrows. Vault states place the relevant action next to the explanation. |
| Requests, data, and preferences | API Client groups Method, URL, and Send, wraps view tabs, and switches between side-by-side and explicit Request/Response views based on pane width. Data Explorer and S3 Drive share connection and empty-state treatment. SQL results use compact rows, sticky headers, and aligned numeric values. Settings, Workspaces, and Help share page insets and typography. |

The desktop tool registry has no standalone encoding or text-processing routes. Markdown and code editors retain their own editing controls and use the shared appearance tokens. The vault continues to use its existing unlock and recovery flow. No new component pattern required a change to the design specification.

## Rendered review

Captures use synthetic examples and an isolated Linux desktop profile. Editor and Appearance captures were also reviewed in Chromium. [Earlier desktop captures](captures/) provide pre-rollout references.

| Interface | Light | Dark |
| --- | --- | --- |
| JSON Formatter | [Split panes](rollout-captures/json-formatter-light.webp) | [Split panes](rollout-captures/json-formatter-dark.webp) |
| JSON Visualizer | [Example graph](rollout-captures/json-visualizer-light.webp) | [Example graph](rollout-captures/json-visualizer-dark.webp) |
| Email Validator | [Bulk upload](rollout-captures/email-bulk-light.webp) | [Field error](rollout-captures/email-invalid-dark.webp) |
| Password Manager | [Empty vault](rollout-captures/password-manager-light.webp) | [Empty vault](rollout-captures/password-manager-dark.webp) |
| Tasks | [Board](rollout-captures/tasks-light.webp) | [Board](rollout-captures/tasks-dark.webp) |
| API Client | [Request](rollout-captures/api-client-light.webp) | [Local sample response](rollout-captures/api-client-dark.webp) |
| Data Explorer | [SQLite results](rollout-captures/data-explorer-light.webp) | [SQLite results](rollout-captures/data-explorer-dark.webp) |
| Settings | [Appearance](rollout-captures/appearance-light.webp) | [Appearance](rollout-captures/appearance-dark.webp) |

Keyboard checks covered switching JSON panes with an arrow key, opening and dismissing its actions menu, and running a read-only SQLite query with Ctrl+Enter. Linux checks covered the vault's locked and unlocked states, invalid email feedback, bulk upload, and a loopback request that returned HTTP 200 and displayed sample JSON in the compact response pane.

See the [compact JSON editor](rollout-captures/json-formatter-compact.webp) at 620 × 780 and the [Tasks status view](rollout-captures/tasks-compact-dark.webp) at 920 × 780.

The Tauri frontend export and TypeScript check passed. Jest reported 1,399 passing tests and 2 skipped across 156 suites. ESLint reported 315 errors and 168 warnings, compared with 318 errors and 168 warnings at the dashboard commit.

Native macOS rendering and live external database, S3, and email-service connections were outside the verification environment.
