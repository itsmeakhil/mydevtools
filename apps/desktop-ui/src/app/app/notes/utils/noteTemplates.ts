// Note templates. The words live in `Notes.templates` (translated); only the
// shape is here: `body` lists heading keys, with list stubs where useful.

export type TemplateId = "blank" | "meeting" | "daily" | "bug";

export interface NoteTemplate {
  id: TemplateId;
  icon: string;
  /** `## heading` keys under Notes.templates.headings, each with an optional stub line. */
  body: { heading: string; stub?: string }[];
}

export const NOTE_TEMPLATES: NoteTemplate[] = [
  { id: "blank", icon: "📄", body: [] },
  {
    id: "meeting",
    icon: "🤝",
    body: [
      { heading: "attendees", stub: "- " },
      { heading: "agenda", stub: "- " },
      { heading: "notes" },
      { heading: "actionItems", stub: "- " },
    ],
  },
  {
    id: "daily",
    icon: "📅",
    body: [
      { heading: "goals", stub: "- " },
      { heading: "notes" },
      { heading: "reflection" },
    ],
  },
  {
    id: "bug",
    icon: "🐛",
    body: [
      { heading: "summary" },
      { heading: "steps", stub: "1. " },
      { heading: "expected" },
      { heading: "actual" },
      { heading: "fix" },
    ],
  },
];

/** The template's Markdown, with headings in the user's language. */
export function templateMarkdown(tpl: NoteTemplate, heading: (key: string) => string): string {
  return tpl.body
    .map((s) => (s.stub ? `## ${heading(s.heading)}\n${s.stub}\n` : `## ${heading(s.heading)}\n`))
    .join("\n");
}
