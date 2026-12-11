'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useTheme } from 'next-themes'
import type { QueryLanguage } from 'vanilla-jsoneditor'
import { IconCopy, IconFilePlus, IconHistory } from '@tabler/icons-react'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { defineMdtThemes, mdtThemeName } from '@/lib/monaco-theme'
import type { ParseResult } from '@/lib/json-studio/stats'
import MonacoEditor from '@/components/lazy/LazyMonaco'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export const QUERY_LANGS = ['jsonpath', 'jmespath', 'jsonquery'] as const
export type QueryLang = (typeof QUERY_LANGS)[number]

export interface QueryState {
  lang: QueryLang
  text: string
  recent: { lang: QueryLang; text: string }[]
}
export const INITIAL_QUERY: QueryState = { lang: 'jsonpath', text: '', recent: [] }

/** Language names and example queries are code, the same in every locale. */
const LANGS: Record<QueryLang, { name: string; placeholder: string; examples: string[] }> = {
  jsonpath: {
    name: 'JSONPath',
    placeholder: '$.items[*].name',
    examples: ['$..name', '$[*]', '$[0]', '$[?(@.price > 10)]', '$..[?(@.active == true)]'],
  },
  jmespath: {
    name: 'JMESPath',
    placeholder: 'items[*].name',
    examples: ['[*].name', '[0]', '[?price > `10`]', 'length(@)', 'sort_by(@, &price)[-1]'],
  },
  jsonquery: {
    name: 'JSON Query',
    placeholder: 'filter(.price > 10) | sort(.price)',
    examples: ['map(.name)', 'filter(.price > 10)', 'sort(.price, "desc")', 'pick(.id, .name)', 'size()'],
  },
}

type Engines = Record<QueryLang, QueryLanguage>
type Outcome = { text: string; count: number } | { error: string } | null

interface QueryLensProps {
  parsed: ParseResult
  docName: string
  state: QueryState
  onState: (next: QueryState) => void
  onOpenDoc: (name: string, text: string) => void
}

export function QueryLens({ parsed, docName, state, onState, onOpenDoc }: QueryLensProps) {
  const t = useTranslations('JsonStudio')
  const { resolvedTheme } = useTheme()
  const { copyToClipboard } = useCopyToClipboard()
  const [engines, setEngines] = useState<Engines | null>(null)
  const [outcome, setOutcome] = useState<Outcome>(null)

  // The query engines ship inside vanilla-jsoneditor, which is its own lazy chunk.
  useEffect(() => {
    let live = true
    void import('vanilla-jsoneditor').then((m) => {
      if (live) setEngines({ jsonpath: m.jsonpathQueryLanguage, jmespath: m.jmespathQueryLanguage, jsonquery: m.jsonQueryLanguage })
    })
    return () => {
      live = false
    }
  }, [])

  const query = state.text.trim()
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!engines || !parsed.ok || !query) return setOutcome(null)
      try {
        const result = engines[state.lang].executeQuery(parsed.value, query, JSON)
        setOutcome({
          text: JSON.stringify(result ?? null, null, 2),
          count: Array.isArray(result) ? result.length : result === undefined ? 0 : 1,
        })
      } catch (e) {
        setOutcome({ error: e instanceof Error ? e.message : String(e) })
      }
    }, 200)
    return () => clearTimeout(timer)
  }, [engines, parsed, query, state.lang])

  /** Keeps a query that produced a result, newest first, without repeats. */
  const remember = () => {
    if (!query || !outcome || 'error' in outcome) return
    const rest = state.recent.filter((r) => r.lang !== state.lang || r.text !== query)
    onState({ ...state, recent: [{ lang: state.lang, text: query }, ...rest].slice(0, 10) })
  }

  const result = outcome && 'text' in outcome ? outcome : null

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-1.5 border-b border-border px-2 py-1.5">
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5" role="tablist">
            {QUERY_LANGS.map((id) => (
              <Button
                key={id}
                role="tab"
                aria-selected={state.lang === id}
                variant={state.lang === id ? 'secondary' : 'ghost'}
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => onState({ ...state, lang: id })}
              >
                {LANGS[id].name}
              </Button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-1">
            {result && (
              <span className="mr-1 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">
                {t('query.matches', { count: result.count })}
              </span>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!state.recent.length} aria-label={t('query.recent')} title={t('query.recent')}>
                  <IconHistory className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-w-[360px]">
                {state.recent.map((r) => (
                  <DropdownMenuItem key={`${r.lang}:${r.text}`} onClick={() => onState({ ...state, lang: r.lang, text: r.text })}>
                    <span className="mr-2 text-[10px] text-muted-foreground">{LANGS[r.lang].name}</span>
                    <span className="truncate font-mono text-xs">{r.text}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              disabled={!result}
              aria-label={t('copy')}
              title={t('copy')}
              onClick={() => void copyToClipboard(result?.text ?? '', { successMessage: t('toastCopied'), errorMessage: t('toastCopyFailed') })}
            >
              <IconCopy className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              disabled={!result}
              aria-label={t('convert.openAsDocument')}
              title={t('convert.openAsDocument')}
              onClick={() => {
                remember()
                onOpenDoc(`${docName} (${LANGS[state.lang].name})`, result?.text ?? '')
              }}
            >
              <IconFilePlus className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <Input
          value={state.text}
          onChange={(e) => onState({ ...state, text: e.target.value })}
          onBlur={remember}
          onKeyDown={(e) => e.key === 'Enter' && remember()}
          placeholder={LANGS[state.lang].placeholder}
          aria-label={t('lens.query')}
          spellCheck={false}
          autoComplete="off"
          className="h-8 font-mono text-xs"
        />
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[11px] text-muted-foreground">{t('query.examples')}</span>
          {LANGS[state.lang].examples.map((example) => (
            <button
              key={example}
              className="rounded-md bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:bg-foreground/[0.09] hover:text-foreground"
              onClick={() => onState({ ...state, text: example })}
            >
              {example}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {result ? (
          <MonacoEditor
            height="100%"
            path="json-studio-query-output"
            language="json"
            value={result.text}
            theme={mdtThemeName(resolvedTheme)}
            beforeMount={defineMdtThemes}
            options={{
              readOnly: true,
              minimap: { enabled: false },
              fontSize: 13,
              scrollBeyondLastLine: false,
              automaticLayout: true,
              padding: { top: 10, bottom: 10 },
            }}
          />
        ) : (
          <div
            className={
              'flex h-full items-center justify-center p-6 text-center text-sm ' +
              (outcome && 'error' in outcome ? 'font-mono text-destructive' : 'text-muted-foreground')
            }
          >
            {outcome && 'error' in outcome ? outcome.error : parsed.ok === false ? t('toastInvalidJson') : t('query.empty')}
          </div>
        )}
      </div>
    </div>
  )
}
