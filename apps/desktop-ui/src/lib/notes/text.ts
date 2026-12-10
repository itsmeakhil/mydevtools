/** Pure text helpers for Notes: wiki links, Markdown import, HTML export. */

/** The title inside the `[[…]]` that covers `offset` in `text`, or null. */
export function wikiLinkAt(text: string, offset: number): string | null {
  for (const m of text.matchAll(/\[\[([^[\]]+)\]\]/g)) {
    if (offset >= m.index && offset <= m.index + m[0].length) return m[1]!.trim() || null
  }
  return null
}

/** A leading `# heading` becomes the title (as our own export writes it), else the file name. */
export function parseMarkdownFile(fileName: string, text: string): { title: string; content: string } {
  const src = text.replace(/^﻿/, "")
  const heading = /^\s*# +(.+?)[ \t]*(?:\r?\n|$)/.exec(src)
  if (heading) return { title: heading[1]!, content: src.slice(heading[0].length).replace(/^(\r?\n)+/, "") }
  return { title: fileName.replace(/\.(md|markdown|txt)$/i, ""), content: src }
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
