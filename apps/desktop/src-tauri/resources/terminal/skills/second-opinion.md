Ask a different agent to read what you have written and say what is wrong with
it, without letting it change anything.

Use this when you are about to finish something you are not sure about: a tricky
diff, a design you picked between two options, a bug you think you fixed. A
second agent, started fresh, has none of the reasoning that led you here, which
is exactly what makes its reading useful.

Give it the code and the question, not your conclusion. "Does this break any
caller of `parseConfig`?" gets you a real answer; "I think this is correct, can
you confirm?" gets you agreement.

Pick an agent that is not the one you are:

    mdt-term list                       # what is already running
    mdt-term run --name review -- codex "Review the staged diff in this repo.
      Question: does the new cache key change behaviour for an empty query?
      Report findings only; do not edit any file."

Then read it back:

    mdt-term wait <id> --until done --timeout 600
    mdt-term read <id> --lines 120

Keep it read-only: say so in the prompt, and do not give it `--worktree` — it has
nothing to write. If it reports something you disagree with, check the claim
against the code before accepting or dismissing it; a confident reviewer can be
wrong in the same register as a correct one.

Close the pane when you have the answer: `mdt-term close <id>`.
