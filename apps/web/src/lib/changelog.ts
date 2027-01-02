export type ChangeType = 'added' | 'improved' | 'fixed' | 'removed'

export type ChangelogEntry = {
  /** Must match the "version" field in apps/desktop/src-tauri/tauri.conf.json for that release. */
  version: string
  /** ISO date, YYYY-MM-DD. */
  date: string
  /** Short headline for the release, e.g. "Unified Data Explorer". */
  title?: string
  /** One or two sentences of context, shown under the headline. */
  summary?: string
  changes: Array<{ type: ChangeType; text: string }>
}

export const changeTypeLabels: Record<ChangeType, string> = {
  added: 'Added',
  improved: 'Improved',
  fixed: 'Fixed',
  removed: 'Removed',
}

/**
 * Newest release first — entries render in array order, so PREPEND each new release.
 * Deliberately not sorted in code: a string sort puts 0.1.10 before 0.1.9, and a semver
 * comparator is code nobody needs when the author controls the order.
 */
export const changelog: ChangelogEntry[] = [
  {
    version: '0.2.10',
    date: '2027-01-02',
    title: 'A quieter theme, and a sidebar that leads with what is waiting',
    summary:
      'Pick the Monochrome preset for an interface held at zero saturation, and find Workspaces sessions grouped by what they need from you.',
    changes: [
      {
        type: 'added',
        text: 'Appearance: a Monochrome theme preset sits beside the default one. The whole interface drops to zero saturation apart from the destructive, success and warning colours, and your accent is kept for focus rings and links only. Charts keep their coloured palette so series stay apart, picking the preset turns the glass material off, and it covers light and dark mode.',
      },
      {
        type: 'improved',
        text: 'Workspaces: the sidebar groups sessions by what they need from you — Needs you, Working, Done, Idle, Shells — and within a group by project, then by longest wait. Each row carries the agent or shell icon, branch, how the status was read and how long it has been blocked. Status marks now differ by shape as well as colour.',
      },
    ],
  },
  {
    version: '0.2.9',
    date: '2026-12-21',
    title: 'One header across the window',
    summary:
      'The brand, the sidebar toggle, your open tools and ⌘K now share a single bar that spans the window. Browse all tools says what each tool does again, and two features are retired.',
    changes: [
      { type: 'improved', text: 'The header runs the full width of the window, above the sidebar and the content pane: wordmark, sidebar toggle, open-tool tabs and ⌘K in one glass capsule, with the macOS window buttons sitting on it.' },
      { type: 'improved', text: 'The sidebar opens straight into its search row, and keeps its place when the header is collapsed to a rail.' },
      { type: 'improved', text: 'Browse all tools shows each tool’s description again; the cards on the home screen stay compact.' },
      { type: 'removed', text: 'Code Snippets is retired. Snippets already saved stay in your local database and nothing is deleted, but the tool is no longer in the app.' },
      { type: 'removed', text: 'API Client: “Open folder as collection” is gone. Folders opened earlier keep loading and saving back to disk; Import → “Import Bruno folder as a copy” is unchanged.' },
    ],
  },
  {
    version: '0.2.8',
    date: '2026-12-20',
    title: 'The triage board returns',
    summary:
      'Every agent pane on one board, sorted by who needs you. The site gets a round of accessibility, performance and platform fixes, and glass surfaces blur everywhere.',
    changes: [
      { type: 'added', text: 'Workspaces: the triage board (⌘B) shows every pane as a card across four columns — Waiting on you, Ready for review, Working, Idle — with agent, branch, age, blocked reason and the last terminal lines.' },
      { type: 'added', text: 'Triage board quick reply types straight into a pane: j/k to move, ↵ to focus, r to reply, e to mark seen.' },
      { type: 'improved', text: 'Dashboard tool cards drop their descriptions for a tighter, faster-to-scan grid.' },
      { type: 'fixed', text: 'Glass surfaces blur in every browser again, and dark cards keep their alpha.' },
      { type: 'fixed', text: 'Fifteen accessibility and usability fixes across the site: a skip link, a mobile menu that traps focus and closes on Escape, labelled search, and reduced-motion support.' },
      { type: 'fixed', text: 'The landing page loads faster and reads clearer — a one-second intro that plays once, a download button that matches your platform, and contrast raised to 4.9:1.' },
    ],
  },
  {
    version: '0.2.7',
    date: '2026-12-14',
    title: 'A faster, keyboard-first Workspaces',
    summary:
      'Agents start in one keystroke, commands always land in a shell, and the sidebar stops re-rendering and re-polling the whole project tree. Password Manager gets its grid view back.',
    changes: [
      { type: 'added', text: 'Workspaces: agents lead the "+" menu, ⌘⇧T opens a tab on the last-used agent, and Changes gains Stage all / Unstage all.' },
      { type: 'added', text: 'Workspaces: the @-mention list and search results work from the keyboard.' },
      { type: 'added', text: 'Password Manager: the grid view is back on desktop, beside the list and its detail panel.' },
      { type: 'improved', text: 'Workspaces reads git in tiers — the open project every 5 seconds, the rest every 30, and any folder the moment a pane in it stops running.' },
      { type: 'improved', text: 'A pane change re-renders only what it touches, and the prompt box loads files, requests and schemas on the first @ rather than on open.' },
      { type: 'improved', text: 'Labels in the collapsed sidebar rail appear at once instead of after about a second.' },
      { type: 'fixed', text: 'A prompt meant for an agent is never run as a shell command, and the Git menu and branch switch type into a shell pane.' },
      { type: 'fixed', text: '⌘K opens the command palette from a terminal, unsent drafts survive, and a second queued prompt is appended instead of replacing the first.' },
    ],
  },
  {
    version: '0.2.6',
    date: '2026-12-11',
    title: 'JSON Studio, keyboard-first Tasks and a rebuilt Password Manager',
    summary:
      'JSON Studio replaces the JSON Formatter and JSON Visualizer, Tasks and Password Manager work from the keyboard with a list and a detail panel, and Notes gains a Trash. The API client says why a request failed.',
    changes: [
      { type: 'added', text: 'JSON Studio: one document as tree, graph, table, chart, query, convert, compare and schema views. The JSON Formatter and JSON Visualizer open it.' },
      { type: 'added', text: 'Tasks from the keyboard: one list with a side panel, task ids, bulk edit, filter chips and saved views.' },
      { type: 'added', text: 'Password Manager with a list and detail panel, Vault Health filters, shortcuts, password history and favourites.' },
      { type: 'added', text: 'A Trash in Notes with restore, and an Email Validator bulk mode for pasted lists and files.' },
      { type: 'improved', text: 'The API client keeps the URL and Params in step, offers Retry on a failed request, and API Keys copies a ready {{vault.<name>}} reference.' },
      { type: 'fixed', text: 'Failed API requests say what went wrong and how long it took, instead of "0 · 0ms · 0.00 KB".' },
      { type: 'fixed', text: 'Environment Manager and API Keys no longer drop or reset what you typed, and copied keys clear from the clipboard after 30 seconds.' },
      { type: 'fixed', text: 'Tasks past the first ten show up, clearing a due date saves, and an offline email lookup says "Not checked" instead of "invalid".' },
    ],
  },
  {
    version: '0.2.5',
    date: '2026-12-10',
    title: 'A home screen built from your work, and a safer Notes',
    summary:
      'The dashboard lists your latest requests, notes, open tasks and connections, and Notes gains Markdown import, links between notes and note search from ⌘K, without losing work to a move, a delete or an autosave.',
    changes: [
      { type: 'added', text: 'Continue where you left off: the dashboard lists your latest API requests, notes, open tasks and database connections, with note titles hidden while the vault is locked.' },
      { type: 'added', text: 'Import Markdown files into Notes, ⌘/Ctrl-click [[Note title]] to open a linked note, and find notes by title from ⌘K.' },
      { type: 'improved', text: 'A simpler home screen without the stats strip or a second search box, and Notes remembers your last note, sort order and open folders.' },
      { type: 'improved', text: 'Deleting a note says how many sub-pages go with it.' },
      { type: 'fixed', text: 'Moving a note under one of its own sub-pages no longer makes the branch disappear.' },
      { type: 'fixed', text: 'An agent appending to an open note is no longer overwritten by the next autosave, and a failed save says so and can be retried.' },
      { type: 'fixed', text: 'Sorting applies to sub-pages, search covers every note, and Notes errors are shown instead of swallowed.' },
    ],
  },
  {
    version: '0.2.4',
    date: '2026-12-06',
    title: 'Tighter agent access, and Workspaces that keep their promises',
    summary:
      'A hardening release for the agent features of 0.2.3: tighter limits on what agents can reach, fixes for schedules, the task sheet and the prompt box, and far less background work in Workspaces.',
    changes: [
      { type: 'improved', text: 'Agent database queries run exactly one statement per call, checked by the database server itself, and secrets a server echoes back are masked in their encoded forms too.' },
      { type: 'improved', text: 'Notes tools follow the same vault lock as databases and the API client, and clearing the agent activity log asks first.' },
      { type: 'improved', text: 'Search history, undo checkpoints and git polling do a fraction of the work they did: search answers in milliseconds and checkpoints hash only changed files.' },
      { type: 'fixed', text: 'Schedules fire even when their tab has never been opened, and the task sheet starts on "New branch" again.' },
      { type: 'fixed', text: 'A prompt the pane refuses stays in the prompt box, and checks or worktree teardown can no longer hang on a process left running.' },
      { type: 'fixed', text: 'An agent tool call that timed out is never started late, so a retry cannot write twice; timeouts show in the activity log.' },
      { type: 'fixed', text: 'Undoing an agent\'s turn removes files with non-ASCII names, and Allow/Deny from the sidebar only answers the prompt it showed.' },
      { type: 'fixed', text: 'The macOS build is no longer stripped, which had damaged its Intel half, and the Linux release ships only MyDevTools packages.' },
    ],
  },
  {
    version: '0.2.3',
    date: '2026-12-05',
    title: 'Workspaces that work with your agents',
    summary:
      'Coding agents in a workspace can now read what you allow — tasks, databases, the API client, notes — over a local MCP server, each behind its own switch and every call logged. Prompting, approving and undoing an agent\'s turn no longer means clicking into its pane.',
    changes: [
      { type: 'added', text: 'A local MCP server for agents in your panes: read tasks, query a database you allowed (always read-only), run API requests with secrets masked, read and append to notes, and list environment names — never a value.' },
      { type: 'added', text: 'An activity log of every agent tool call, in the Changes panel and on the dashboard. A locked vault stops any tool that reads protected data, mid-call too.' },
      { type: 'added', text: 'A prompt box (⌘⇧P) to write to any agent pane, with @ to insert a file, a failed command, a saved request or a table. "Ask an agent" buttons on SQL results, API responses, changed files and failed commands fill it for you.' },
      { type: 'added', text: 'Answer Claude Code\'s approval prompts from the Needs-you box, and undo an agent\'s last turn from the Changes panel.' },
      { type: 'added', text: 'A sheet for starting a task from a new branch, an existing branch or a pull request, with an agent, environment, layout and first prompt — plus per-project setup and teardown commands.' },
      { type: 'added', text: 'Run a project\'s checks on a task without opening a pane, a Ready to review list, pinned tasks, diff size on every row and a warning when two tasks change the same files.' },
      { type: 'improved', text: 'Schedules fire whenever the app is open, can repeat every N minutes, and keep their last results. Repeat a prompt into an agent pane every few minutes.' },
      { type: 'improved', text: 'Large SQL results stream from PostgreSQL and MySQL, and the results table renders only visible rows, so huge tables stay fast and light on memory.' },
      { type: 'improved', text: '"Open in" shows real app icons and adds Antigravity and GitHub; the agent menu lists only CLIs you have installed. An Unlock vault button appears wherever the vault blocks you.' },
      { type: 'fixed', text: 'Opt-in usage telemetry was silently off in some builds, and a task started inside a worktree was created in the wrong folder.' },
    ],
  },
  {
    version: '0.2.2',
    date: '2026-12-03',
    title: 'Workspaces: one tab per piece of work',
    summary:
      'The terminal becomes Workspaces — each tab keeps its project\'s git changes, files, pull request and coding agents in one window. Panes now know where each command began and ended, so finished commands carry their exit code, printed file paths open in your editor, and vault secrets stay masked in everything a pane shows or saves.',
    changes: [
      { type: 'added', text: 'A changes panel per workspace: status tree, commits and branches, with stage, unstage, discard, commit and diffs against the committed file.' },
      { type: 'added', text: 'Pull request state from your local gh, plus pull, push, update from base, merge and the three merge methods — typed into the pane so you see every command before it runs.' },
      { type: 'added', text: 'A files panel and file editing: open any project file, save it, and have the tree follow the file you are on. A changed file on disk refuses the write instead of overwriting someone else\'s edit.' },
      { type: 'added', text: 'Every workspace is a sidebar row with its branch, age, status and PR number. Search finds open and recently closed workspaces and lines inside the current one, and closed workspaces reopen where you left them.' },
      { type: 'added', text: 'Scheduled tabs that start a command at a time of day on the weekdays you pick, and usage meters for agents that record their own limit windows.' },
      { type: 'added', text: 'Command blocks: hover a finished command for its exit code and duration, copy its output, or run it again. Failed commands get a mark on the scrollbar and a shortcut to jump between them.' },
      { type: 'added', text: 'Clickable file references and local server chips in pane output — open a file at its line in VS Code, Cursor or Zed, and open a server a pane started in your browser or as an API Client request.' },
      { type: 'added', text: 'Open a pane with secrets from your vault. Values are masked in the live screen, the scrollback, the replay after reattach and the saved session.' },
      { type: 'improved', text: 'The code editor and all fonts now ship inside the app, so editors open with no network and the desktop app trusts no remote script host.' },
      { type: 'improved', text: 'Closing a workspace asks only when something would be lost: a running command, an agent waiting on you, helper panes or unsaved edits.' },
      { type: 'fixed', text: 'The language picker now works in packaged builds — your choice is read back on launch instead of being stored and ignored.' },
      { type: 'fixed', text: 'Database explorer: MongoDB queries with Extended JSON values ($oid, $date) no longer fail, and the query builder keeps its field list when a filter returns no documents.' },
      { type: 'removed', text: 'The terminal triage board, replaced by the workspace sidebar. Its shortcut is free again, so it reaches whatever runs in the pane.' },
    ],
  },
  {
    version: '0.2.1',
    date: '2026-11-20',
    title: 'Deeper API testing and terminals for coding agents',
    summary:
      'The API Client gains collection defaults, richer scripts, Bruno folder editing and a command-line runner. Terminal panes track coding agents, restore sessions and launch tasks in separate git worktrees.',
    changes: [
      { type: 'added', text: 'API Client: collection-level auth, headers, variables and scripts; global and secret variables; async scripts with pm.sendRequest; and an Assertions tab for checks without scripts.' },
      { type: 'added', text: 'Open and edit Bruno folders in place, sync collections from OpenAPI, export collection docs as an offline HTML file, and run collections from a terminal or CI with mdt run.' },
      { type: 'added', text: 'API Client: client certificates, custom CAs, HTTP/HTTPS/SOCKS5 proxies, live SSE and NDJSON responses, streaming gRPC, GraphQL autocomplete and a JSONPath response filter.' },
      { type: 'added', text: 'Terminal: agent status, a board of panes waiting for attention, saved launch commands, git worktree tasks, session resume, scrollback search, layout presets and configurable notifications.' },
      { type: 'added', text: 'Open saved database connections, environment variables and API requests in terminal panes. Project terminal configs require approval before their commands run; helper panes can be enabled per project.' },
      { type: 'improved', text: 'No auth now sends no authentication. Existing saved requests are migrated to Inherit to preserve their behavior, with a database backup before migration.' },
      { type: 'fixed', text: 'Fixed a macOS launch crash caused by duplicate main windows, edits lost when quitting soon after opening a tab, and split multi-byte characters in SSE streams.' },
      { type: 'fixed', text: 'Cross-site redirects no longer forward credentials, collection share links omit literal credentials, and terminal connection secrets stay out of shell history.' },
    ],
  },
  {
    version: '0.2.0',
    date: '2026-11-05',
    title: 'Drag to reorder terminal tabs, and links that open where they should',
    summary:
      'Rearrange terminal tabs by dragging them, and click links straight from terminal output. Links anywhere in the app now open in your default browser.',
    changes: [
      { type: 'added', text: 'Terminal: drag a tab in the tab bar, or a terminal row in the sidebar, onto another tab of the same project to move it there. Running shells keep going while they move.' },
      { type: 'added', text: 'Terminal: links in terminal output are clickable. Plain URLs and OSC 8 hyperlinks open in your default browser.' },
      { type: 'improved', text: 'JSON Formatter, JSON Visualizer and Email Validator have a compact title bar matching Notes and Password Manager, leaving more room for your content. The tool launcher is gone from the header; hover the title for the tool’s description.' },
      { type: 'fixed', text: 'External links open in your default browser. Previously links that opened a new window did nothing, and other external links replaced the app’s own window with the web page.' },
      { type: 'fixed', text: 'Terminal: closing a tab no longer makes the next new tab reuse an existing number, so you never see two “Terminal 2” tabs.' },
    ],
  },
  {
    version: '0.1.20',
    date: '2026-11-04',
    title: 'A built-in terminal that knows when Claude needs you',
    summary:
      'MyDevTools now has its own terminal: group terminals by project, open them in tabs and split panes, and see each project’s git branch and changes at a glance. Terminals launched from the app tell you when Claude Code is waiting on you.',
    changes: [
      { type: 'added', text: 'Terminal: a built-in terminal. Group terminals by project, open them in tabs and split panes, and see each project’s git branch and changed-file count in the sidebar and status bar. Scrollback survives switching tools, and your layout is kept between launches.' },
      { type: 'added', text: 'Terminal: Claude Code awareness. Terminals launched from the app report when Claude is working or waiting on you, collected in a “Needs you” inbox. On macOS you get a “Claude needs you” notification and a Dock badge with the waiting count, and clicking the notification jumps to that terminal.' },
      { type: 'added', text: 'Terminal: double-click a terminal in the sidebar to rename it. Enter saves, Esc cancels, and an empty name falls back to the shell’s window title.' },
      { type: 'added', text: 'The sidebar’s Terminal entry shows how many terminals are waiting on you.' },
      { type: 'added', text: 'On macOS, closing the window hides the app instead of quitting, and quitting while terminals are still running asks first.' },
      { type: 'fixed', text: 'Data Explorer: MongoDB collection tables scroll again. Large collections no longer clip the table, status bar and pagination.' },
      { type: 'fixed', text: 'Copy from a code editor’s context menu works in the desktop app, and clicking or typing in an editor no longer logs clipboard errors.' },
      { type: 'fixed', text: '⌘W no longer closes a pane while a dialog or the rename field is open.' },
      { type: 'fixed', text: 'If a quit is blocked because terminal state failed to save, the app always explains why.' },
    ],
  },
  {
    version: '0.1.19',
    date: '2026-11-03',
    title: 'A native look, and a focused toolkit',
    summary:
      'MyDevTools now looks and feels like a Mac app: a Liquid Glass design with a translucent sidebar that picks up your desktop, your own accent color everywhere, and dark mode by default. The toolkit is trimmed to its core — the API client, databases, the encrypted vault and project notes — and Secure Files now handles files up to 5 GB.',
    changes: [
      { type: 'added', text: 'Liquid Glass design: a frosted sidebar and toolbar with native macOS vibrancy and floating panes, while editors, tables and inputs stay solid and sharp.' },
      { type: 'added', text: 'A new sidebar with search, pinned tools and every category in one place. Pin a tool from its row, and collapse the sidebar to an icon rail with ⌃⌘S.' },
      { type: 'added', text: 'A wheel-and-sliders color picker in Settings → Appearance, next to the preset list: pick any accent, type a hex value, and see its contrast on light and dark text. Buttons, selection and focus follow it across the app.' },
      { type: 'added', text: 'Reduce transparency in Settings → Appearance swaps glass for solid surfaces. The macOS accessibility setting is honored too.' },
      { type: 'added', text: 'A status bar showing whether your vault is locked, the active workspace and the app version.' },
      { type: 'added', text: 'API Client: import a Bruno collection by opening its folder. Requests and environments come across; the Bruno folder itself is left untouched.' },
      { type: 'improved', text: 'Secure Files encrypts and decrypts as a stream, so files up to 5 GB work without being loaded into memory. Imports show progress and can be cancelled.' },
      { type: 'improved', text: 'New installs start in dark mode. Light and system themes are one click away, and your saved choice is kept.' },
      { type: 'improved', text: 'The command palette (⌘K), menus and dialogs share the new glass look, and every tool header shows its icon in your accent color.' },
      { type: 'improved', text: 'Updated the app framework and libraries, including the resizable panels used by split views.' },
      { type: 'fixed', text: 'Tabs for tools that no longer exist stop reappearing after a restart.' },
      { type: 'fixed', text: 'The SQL and MongoDB query editors use the app’s editor theme instead of a stock grey one.' },
      { type: 'fixed', text: 'The first-run walkthrough no longer mentions sync — everything stays on your device.' },
      { type: 'removed', text: 'Trimmed the app to a focused core. Removed the Break Room games; the Media & Design, Generators and Converters tools; the Network & API utilities other than the API Client; JWT, PEM, Encryption Playground, Bcrypt and Bookmarks; and the formatters other than JSON Formatter and JSON Visualizer. Data you saved in them stays in your local database.' },
      { type: 'removed', text: 'The dashboard Analytics tab.' },
    ],
  },
  {
    version: '0.1.18',
    date: '2026-09-22',
    title: 'Downloads that actually save',
    summary:
      'Saving a file worked in some tools and silently did nothing in others. Every download in the app now goes through one path, so the file lands on your disk and you get told where — across 30 tools. Linux also gains ARM64 packages, alongside fixes to the JSON formatter, beautify/minify and the recently-used list.',
    changes: [
      { type: 'added', text: 'Linux on ARM64: this release ships an arm64 .deb and an aarch64 AppImage, so Raspberry Pi, ARM servers and Linux VMs on Apple Silicon get a native build instead of nothing.' },
      { type: 'fixed', text: 'Downloads now work everywhere. Exporting, saving or downloading a file was silently doing nothing in a number of tools — every one of them now saves properly and confirms where the file went.' },
      { type: 'fixed', text: 'Favicon Generator: downloading your generated icons works again.' },
      { type: 'fixed', text: 'JSON Formatter: a saved document can be loaded back into either pane, instead of only the one it was saved from.' },
      { type: 'fixed', text: 'Beautify & Minify: the output panel is syntax-highlighted, so the result is readable instead of a wall of plain text.' },
      { type: 'fixed', text: 'The recently-used section on the dashboard lists what you actually opened last.' },
      { type: 'fixed', text: 'Keycode Inspector labels its fields in plain language rather than raw DOM property names.' },
      { type: 'removed', text: 'Dropped a download button in the JSON Schema tool that never produced a file.' },
    ],
  },
  {
    version: '0.1.17',
    date: '2026-08-31',
    title: 'Maintenance and updated libraries',
    summary:
      'A maintenance release. No new tools this time — the database drivers, token counter and the libraries the app is built on are updated to their latest versions, and one dependency the app never used is gone.',
    changes: [
      { type: 'improved', text: 'Updated the MongoDB driver, so the MongoDB client keeps working against current server versions.' },
      { type: 'improved', text: 'Updated the MySQL driver used by the SQL client.' },
      { type: 'improved', text: 'Updated the tokenizer behind the LLM Token Counter to its latest release.' },
      { type: 'improved', text: 'Refreshed the app framework and the libraries behind Markdown rendering, XML parsing, SVG optimisation and Protobuf decoding.' },
      { type: 'removed', text: 'Removed an unused Redis client that was being bundled into the app but never called — the Redis tool has always talked to Redis natively.' },
    ],
  },
  {
    version: '0.1.16',
    date: '2026-08-25',
    title: 'Secure Files, and a sidebar that gets out of the way',
    summary:
      'A new Secure Files tool keeps documents encrypted on your disk, where even the filename gives nothing away. Settings is now organised into tabs, and every tool sidebar can be collapsed to an icon rail, resized, and toggled from the keyboard.',
    changes: [
      { type: 'added', text: 'Secure Files: store documents encrypted on your device. Filenames, folders, sizes and timestamps are encrypted along with the contents, so nothing on disk reveals what you kept.' },
      { type: 'added', text: 'A storage overview in Secure Files showing what you are holding, broken down by file type, plus thumbnails for images in grid view.' },
      { type: 'added', text: 'The encrypted file format is documented and has a standalone command-line tool, so you can decrypt your own files without the app.' },
      { type: 'added', text: 'Settings is split into four tabs — Profile, Appearance, Security, and Backup & data — instead of one long scroll.' },
      { type: 'added', text: 'Collapse any tool sidebar to a compact icon rail that still shows your sections and filters, and toggle it with Cmd+\\.' },
      { type: 'added', text: 'Drag a tool sidebar to whatever width suits it — each tool remembers its own.' },
      { type: 'improved', text: 'Reworked the Security tools — bcrypt generator, JWT decoder, PEM certificate decoder, encryption playground and email validator now share one consistent layout.' },
      { type: 'improved', text: 'Same treatment for the Network & API tools: cURL to code, HTTP status codes, IP subnet calculator and MIME type lookup.' },
      { type: 'improved', text: 'Secure Files is translated into all 27 in-app languages, as are the new sidebar controls.' },
      { type: 'fixed', text: 'The Notes sidebar stays hidden until your vault is unlocked, instead of briefly showing an empty list.' },
      { type: 'fixed', text: 'The dashboard greets you by the profile name you set, not a placeholder.' },
      { type: 'fixed', text: 'A collapsed tool sidebar keeps its items and spacing, and only one toggle icon shows at a time.' },
    ],
  },
  {
    version: '0.1.15',
    date: '2026-08-22',
    title: 'MyDevTools on Linux',
    summary:
      'The desktop app now runs on Linux, published in the same release as macOS so you can grab the build for your machine in one place. This release also brings a consistent layout across 42 tools, a factory reset for your local data, and refreshed database and networking libraries.',
    changes: [
      { type: 'added', text: 'Linux support: install with a .deb on Debian and Ubuntu (22.04 or newer), or run the AppImage without installing anything.' },
      { type: 'added', text: 'Linux builds for Intel/AMD (x86_64). ARM64 packages are not part of this release.' },
      { type: 'added', text: 'Factory reset — wipe every note, bookmark, task and vault entry from your device and start over, from Settings.' },
      { type: 'added', text: 'A tool launcher that surfaces the tools that match how you actually work.' },
      { type: 'improved', text: 'All 14 Formatters, 15 Converters and 13 Generators now share the same layout, so input, output and actions sit where you expect in every one of them.' },
      { type: 'improved', text: 'On Linux your database key is kept in the system keyring (GNOME Keyring or KWallet), the same way the macOS build uses the Keychain.' },
      { type: 'improved', text: 'macOS and Linux are now published together in a single release instead of separate ones.' },
      { type: 'improved', text: 'Updated the bundled database and networking libraries, including the encrypted-database engine.' },
      { type: 'fixed', text: 'The window title bar no longer leaves an empty gap on Linux, where it reserved room for the macOS window buttons.' },
      { type: 'fixed', text: 'Rough edges in the editor canvas and the Tasks composer.' },
    ],
  },
  {
    version: '0.1.14',
    date: '2026-08-14',
    title: 'Reorderable tabs and a refreshed sidebar',
    summary:
      'Open tabs can now be dragged into whatever order you like, the tool sidebar has been reworked, and a few rough edges in Notes and the Markdown tool are smoothed out.',
    changes: [
      { type: 'added', text: 'Drag open tabs to rearrange them in any order.' },
      { type: 'improved', text: 'Reworked the tool sidebar.' },
      { type: 'fixed', text: 'A layout glitch in Notes.' },
      { type: 'fixed', text: 'The Markdown tool now shows the correct notification after a download.' },
    ],
  },
  {
    version: '0.1.13',
    date: '2026-08-13',
    title: 'Open source, and no account at all',
    summary:
      'MyDevTools is now open source under the GNU AGPLv3, and the account layer is gone for good. There is no sign-up, no sign-in and no activation — download the app, open it, and start working. The server it used to talk to has been deleted from the project, so the app is completely offline and free for everyone.',
    changes: [
      { type: 'added', text: 'MyDevTools is open source, licensed under the GNU AGPLv3. Read the code, build it yourself, or fork it.' },
      { type: 'added', text: 'A local profile in Settings: set the display name and avatar the app shows you. It lives on your device and is not an account.' },
      { type: 'added', text: 'Images in notes work offline — they are stored inside the note itself, in the encrypted local database, up to 2 MB each.' },
      { type: 'removed', text: 'Accounts, sign-in and the one-time browser activation. The app opens straight to your dashboard.' },
      { type: 'removed', text: 'Passkeys, the web dashboard, and everything else that existed only to identify you to a server.' },
      { type: 'removed', text: 'Shared and team workspaces, which needed an account to work. Your local workspace is unchanged.' },
      { type: 'improved', text: 'Your encrypted vault, master password, and backup codes are untouched by this change — same keys, same data, same lock.' },
      { type: 'improved', text: 'Updating to this version deletes the leftover sign-in tokens from your local database. Nothing on your device still holds a session for a service that no longer exists.' },
    ],
  },
  {
    version: '0.1.12',
    date: '2026-08-12',
    title: 'SQL databases in Data Explorer, and a hardened password vault',
    summary:
      'Data Explorer becomes a full database workspace: PostgreSQL, MySQL, MariaDB and SQLite join the existing sources, with credentials encrypted on your device. The password manager gets a real strength model, an encrypted export, imports from the other managers, and a breach check that admits when it could not reach the service.',
    changes: [
      { type: 'added', text: 'SQL databases in Data Explorer: PostgreSQL, MySQL, and MariaDB, each with a schema tree, a SQL editor, saved queries and history, and an editable result grid.' },
      { type: 'added', text: 'SQLite support: open a database file straight from disk — no server and no credentials to configure.' },
      { type: 'added', text: 'Paste a full database connection URL into the host field and every other field fills itself in.' },
      { type: 'added', text: 'Encrypted vault export, protected by a passphrase you choose, alongside the existing plain-text option.' },
      { type: 'added', text: 'Import passwords from Bitwarden, 1Password, Chrome, KeePass, and LastPass CSV exports.' },
      { type: 'improved', text: 'Password strength is now judged by how guessable a password really is — dictionary words, keyboard runs, repeats, and letter-for-symbol substitutions — instead of counting character types. Expect some passwords in your vault to be rescored.' },
      { type: 'improved', text: 'Importing passwords shows what will be added, what is already in your vault, and what cannot be read, before anything is written.' },
      { type: 'improved', text: 'Exporting your vault now asks for your master password first.' },
      { type: 'improved', text: 'Site icons in the password manager are off by default, so no icon service learns which sites you hold accounts on. There is a switch in Settings.' },
      { type: 'improved', text: 'Read-only database connections are now enforced by the database itself, not only hidden in the interface.' },
      { type: 'improved', text: 'Long-running SQL queries stop on their own instead of hanging, and you can walk away from one without waiting for it.' },
      { type: 'improved', text: 'Every new data source and password-manager screen is translated into all 27 in-app languages.' },
      { type: 'fixed', text: 'A breach lookup that fails now says so, instead of showing the password as safe.' },
      { type: 'fixed', text: 'Copying a second password no longer wipes it from the clipboard early, and the clipboard is only cleared if it still holds what you copied.' },
      { type: 'fixed', text: 'An interrupted password import reports how many entries were actually added.' },
      { type: 'fixed', text: 'Editing a cell whose filter matches more than one row is rolled back instead of quietly changing all of them.' },
      { type: 'fixed', text: 'Query results containing two columns with the same name no longer lose one of them.' },
      { type: 'fixed', text: 'Binary column values show as hex with their real size instead of corrupted text, and timestamps keep their fractional seconds.' },
      { type: 'fixed', text: 'Database errors now say what actually went wrong instead of a generic failure message.' },
      { type: 'fixed', text: 'A result grid that shows only the first rows now says so, instead of implying it holds the whole table.' },
      { type: 'fixed', text: 'A mistyped SQLite path reports an error instead of silently creating an empty database.' },
    ],
  },
  {
    version: '0.1.11',
    date: '2026-08-10',
    title: 'Firestore and Elasticsearch in Data Explorer',
    summary:
      'Two more sources join Data Explorer — Cloud Firestore and Elasticsearch — each with the full browse-and-edit toolset and connection credentials encrypted on your device.',
    changes: [
      { type: 'added', text: 'Firestore support: browse collections and subcollections, page through documents with filters, and create, edit, and delete with typed-value patches and orphan warnings.' },
      { type: 'added', text: 'Elasticsearch support: connect to a cluster and search your indices from the Data Explorer.' },
      { type: 'improved', text: 'Firestore and Elasticsearch are translated into all 27 in-app languages.' },
      { type: 'improved', text: 'Reworked in-app update experience with a progress modal.' },
    ],
  },
  {
    version: '0.1.10',
    date: '2026-08-05',
    title: 'Data Explorer — one workspace for MongoDB and Redis',
    summary:
      'The separate NoSQL explorer is now Data Explorer: a single workspace where each connection picks its own source and gets the full toolset for it. MongoDB and Redis ship first, with connection credentials encrypted on your device.',
    changes: [
      { type: 'added', text: 'Data Explorer — unified sidebar, tab bar, and connection dialog covering every data source in one place.' },
      { type: 'added', text: 'Redis support: browse keys, edit values, use pub/sub, and run commands from a console.' },
      { type: 'added', text: 'MongoDB in the new workspace: collection browsing, document queries, aggregation pipelines, and index management.' },
      { type: 'added', text: 'One-click import of connections saved in the old NoSQL explorer, de-duplicated against connections you already have.' },
      { type: 'added', text: 'Unified connection vault — every connection is stored as encrypted JSON on your device.' },
      { type: 'improved', text: 'The MongoDB dialect (MongoDB, DocumentDB, Cosmos DB) is inferred from your connection string instead of being asked for.' },
      { type: 'improved', text: 'The data source picker is a dropdown, so adding sources no longer crowds the dialog.' },
      { type: 'improved', text: 'Data Explorer is translated into all 27 in-app languages.' },
      { type: 'improved', text: 'Cleaner tool headers and a reworked top bar across the app.' },
      { type: 'fixed', text: 'Redis error messages scrub credentials — connection URLs and passwords never reach a toast, even when the message cannot be parsed.' },
      { type: 'fixed', text: 'Deleting a single document now asks for confirmation.' },
      { type: 'fixed', text: 'Read-only mode applies immediately instead of only after reconnecting.' },
      { type: 'fixed', text: 'Tabs belonging to a removed connection are pruned instead of lingering, and restoring a session no longer reopens invalid tabs.' },
      { type: 'fixed', text: 'Accessible labels on sidebar controls and a working menu trigger on small windows.' },
    ],
  },
  {
    version: '0.1.9',
    date: '2026-07-24',
    title: 'Update progress and NoSQL depth',
    summary:
      'Updates now show live progress instead of applying invisibly, and the NoSQL explorer gained code generation and write-safety guards for hosted Mongo-wire databases.',
    changes: [
      { type: 'added', text: 'App-wide update progress modal with a corner pill, so downloads and installs are visible instead of silent.' },
      { type: 'added', text: 'Query code generator and schema export in the NoSQL explorer.' },
      { type: 'added', text: 'Email validator tool.' },
      { type: 'added', text: 'Write-safety guards for DocumentDB and Cosmos DB, which accept Mongo-wire commands but reject some of them.' },
      { type: 'improved', text: 'Update failures now show a translated title in all 27 in-app languages.' },
      { type: 'improved', text: 'Connection-string errors are worded for every Mongo-wire dialect, not just MongoDB.' },
      { type: 'fixed', text: 'Removed a meaningless percentage readout during the install phase of an update.' },
    ],
  },
  {
    version: '0.1.8',
    date: '2026-07-20',
    title: 'Interface polish',
    changes: [
      { type: 'improved', text: 'Layout, spacing, and contrast passes across the tool surfaces and the API client response panel.' },
      { type: 'fixed', text: 'Assorted visual glitches reported after the 0.1.6 interface revamp.' },
    ],
  },
  {
    version: '0.1.7',
    date: '2026-07-20',
    title: 'Interface polish',
    changes: [
      { type: 'improved', text: 'Follow-up refinements to the reworked navigation and workspace canvas.' },
    ],
  },
  {
    version: '0.1.6',
    date: '2026-07-18',
    title: 'Pro-instrument interface revamp',
    summary:
      'The biggest visual change since launch: a full-width workspace canvas, grouped top navigation, and a rebuilt landing page.',
    changes: [
      { type: 'added', text: 'Full-width workspace canvas with a grouped top navigation strip.' },
      { type: 'improved', text: 'Rebuilt landing page with an animated hero and clearer workspace framing.' },
      { type: 'improved', text: 'Unified the brand gradient to indigo across the app and the site.' },
    ],
  },
  {
    version: '0.1.5',
    date: '2026-07-17',
    title: 'Stability release',
    changes: [
      { type: 'fixed', text: 'Bookmark manager layout and interaction fixes.' },
      { type: 'fixed', text: 'Assorted interface fixes across tool pages.' },
    ],
  },
  {
    version: '0.1.4',
    date: '2026-07-17',
    title: 'Stability release',
    changes: [
      { type: 'fixed', text: 'Interface fixes across tool pages and the dashboard.' },
    ],
  },
  {
    version: '0.1.3',
    date: '2026-07-16',
    title: 'Silent auto-update',
    changes: [
      { type: 'improved', text: 'Updates download and apply in the background with no prompt — the first build where auto-update is fully hands-off.' },
    ],
  },
  {
    version: '0.1.2',
    date: '2026-07-16',
    title: 'Release tooling',
    changes: [
      { type: 'added', text: 'Local release script for producing signed builds outside CI.' },
      { type: 'added', text: 'Bundle analyzer wired into the desktop build, gated behind an environment flag.' },
    ],
  },
  {
    version: '0.1.1',
    date: '2026-07-15',
    title: 'Auto-update pipeline',
    changes: [
      { type: 'added', text: 'App version shown in the sidebar footer.' },
      { type: 'improved', text: 'Release artifacts are mirrored to a public repository so the in-app updater can reach them.' },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-07-15',
    title: 'First public release',
    summary:
      'The first downloadable MyDevTools desktop build for macOS — 80+ developer tools that run on your device and work offline.',
    changes: [
      { type: 'added', text: 'Formatters, converters, generators, validators, cryptography, and network tools in one app.' },
      { type: 'added', text: 'Notes, bookmarks, tasks, and an API client, stored in an encrypted local vault.' },
      { type: 'added', text: 'One-time activation, then the app runs fully offline — no per-session sign-in.' },
    ],
  },
]

/** Most recent release — same version string as tauri.conf.json on the shipped build. */
export const latestRelease = changelog[0]
