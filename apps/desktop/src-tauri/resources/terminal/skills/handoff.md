Hand a self-contained piece of work to a helper agent, with everything it needs
to start, and read its answer when it is done.

Use this when a piece of the task is independent of what you are doing next: a
migration in another package, a test suite to get green, a refactor behind an
interface you have already fixed. Do not use it for work whose result you need
in your next step — run that yourself.

Write the brief first, then start the helper. A brief that fits in one screen
should say:

- **Goal**, in one sentence, and what "done" looks like.
- **Where**: the files or directories it should touch, and the ones it must not.
- **State**: what you already changed. `git diff --stat` is usually enough;
  paste the part that matters if the diff is large.
- **Checks**: the exact command that proves it works, e.g. `pnpm test -- auth`.
- **Constraints**: what you have already ruled out, and anything it must keep
  (a public API, a config key, a file it should not reformat).

Starting it, with its own git branch and checkout so its edits cannot collide
with yours:

    mdt-term run --name migrate --worktree db-migrate -- claude "$(cat brief.md)"

Then wait for it and read the result:

    mdt-term wait <id> --until done --timeout 900
    mdt-term read <id> --lines 120

If it comes back `blocked`, it is asking a question: read the tail, answer with
`mdt-term send <id> '<answer>'`, and wait again. Close it when you are finished
with it (`mdt-term close <id>`); its branch stays, so you can review the diff in
the worktree folder and merge it yourself.

What a helper cannot do: start helpers of its own, or see your pane. Everything
it should know has to be in the brief.
