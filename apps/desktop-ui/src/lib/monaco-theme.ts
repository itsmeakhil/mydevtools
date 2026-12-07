/**
 * Shared Monaco themes for every editor tool (JSON, SQL, YAML, GraphQL, snippets…).
 *
 * Monaco accepts sRGB hex values instead of CSS variables. Mirror the
 * workbench's recess, selection and overlay roles for both appearances.
 */
import type { Monaco } from '@monaco-editor/react'

export const MDT_DARK = 'mdt-dark'
export const MDT_LIGHT = 'mdt-light'

const TRANSPARENT = '#00000000'

// Defined once per Monaco instance; defineTheme is global, re-running is wasteful.
let defined = false

export function defineMdtThemes(monaco: Monaco): void {
  if (defined) return
  defined = true

  monaco.editor.defineTheme(MDT_DARK, {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '96A49C' },
      { token: 'string', foreground: 'EFD1A2' },
      { token: 'number', foreground: 'C9DCA5' },
      { token: 'keyword', foreground: 'DBD7F1' },
      { token: 'type', foreground: 'B8CCF2' },
    ],
    colors: {
      'editor.background': '#1B201E',
      'editor.foreground': '#EDF1EE',
      'editorGutter.background': TRANSPARENT,
      'minimap.background': TRANSPARENT,
      'editorLineNumber.foreground': '#96A49C',
      'editorLineNumber.activeForeground': '#EDF1EE',
      'editor.lineHighlightBackground': '#202523',
      'editor.lineHighlightBorder': TRANSPARENT,
      'editor.selectionBackground': '#34483D',
      'editor.inactiveSelectionBackground': '#303A35',
      'editorIndentGuide.background1': '#363E39',
      'editorIndentGuide.activeBackground1': '#76847A',
      'editorBracketMatch.background': '#34483D',
      'editorBracketMatch.border': '#B2E5C7',
      'scrollbarSlider.background': '#74837970',
      'scrollbarSlider.hoverBackground': '#748379A6',
      'scrollbarSlider.activeBackground': '#748379',
      'editorWidget.background': '#2A322E',
      'editorWidget.border': '#363E39',
      'editorCursor.foreground': '#A7DCBC',
    },
  })

  monaco.editor.defineTheme(MDT_LIGHT, {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '57675D' },
      { token: 'string', foreground: '6B471E' },
      { token: 'number', foreground: '415729' },
      { token: 'keyword', foreground: '50476D' },
      { token: 'type', foreground: '334F79' },
    ],
    colors: {
      'editor.background': '#EDF1EB',
      'editor.foreground': '#222E27',
      'editorGutter.background': TRANSPARENT,
      'minimap.background': TRANSPARENT,
      'editorLineNumber.foreground': '#57675D',
      'editorLineNumber.activeForeground': '#222E27',
      'editor.lineHighlightBackground': '#F6F8F4',
      'editor.lineHighlightBorder': TRANSPARENT,
      'editor.selectionBackground': '#DBEADE',
      'editor.inactiveSelectionBackground': '#E6EEE7',
      'editorIndentGuide.background1': '#D4DDD5',
      'editorIndentGuide.activeBackground1': '#7C8B81',
      'editorBracketMatch.background': '#DBEADE',
      'editorBracketMatch.border': '#316E51',
      'scrollbarSlider.background': '#7C8B8170',
      'scrollbarSlider.hoverBackground': '#7C8B81A6',
      'scrollbarSlider.activeBackground': '#7C8B81',
      'editorWidget.background': '#FFFFFF',
      'editorWidget.border': '#D4DDD5',
      'editorCursor.foreground': '#276044',
    },
  })
}

/** Pick the MDT theme for the current resolved next-themes value (dark-default). */
export function mdtThemeName(resolvedTheme: string | undefined): string {
  return resolvedTheme === 'light' ? MDT_LIGHT : MDT_DARK
}
