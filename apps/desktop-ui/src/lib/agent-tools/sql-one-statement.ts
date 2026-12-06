/**
 * One statement per tool call. Read-only is enforced by the server session, not
 * by reading SQL, so this is hygiene rather than the guard: it keeps a call from
 * being a script whose second statement nobody looked at.
 *
 * Mirrors what Rust's `split_sql_statements` counts as a boundary: a `;` that is
 * not inside a string, an identifier quote, or a comment. Like the splitter, a
 * backslash escapes nothing: disagreeing with it once let `'x\'; …` pass here as
 * one statement and run there as three. The real check is in Rust, where the
 * agent's `oneStatement` flag makes the server itself parse exactly one.
 */
export function oneStatement(sql: string): boolean {
  let i = 0
  let seenAfterSemicolon = false
  let semicolons = 0
  const n = sql.length
  while (i < n) {
    const c = sql[i]
    // Strings and quoted identifiers: a `;` inside one is data, not a boundary.
    if (c === "'" || c === '"' || c === "`") {
      const quote = c
      i++
      while (i < n) {
        if (sql[i] === quote) {
          // '' and "" are an escaped quote, not the end.
          if (sql[i + 1] === quote) i += 2
          else {
            i++
            break
          }
        } else i++
      }
      if (semicolons > 0) seenAfterSemicolon = true
      continue
    }
    if (c === "-" && sql[i + 1] === "-") {
      while (i < n && sql[i] !== "\n") i++
      continue
    }
    if (c === "/" && sql[i + 1] === "*") {
      i += 2
      while (i < n && !(sql[i] === "*" && sql[i + 1] === "/")) i++
      i += 2
      continue
    }
    if (c === ";") {
      semicolons++
      i++
      continue
    }
    if (semicolons > 0 && !/\s/.test(c)) seenAfterSemicolon = true
    i++
  }
  // A single trailing `;` is one statement; anything after it is a second.
  return !seenAfterSemicolon
}
