'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'use-intl'
import type { Validator } from 'vanilla-jsoneditor'
import { IconCircleCheck, IconFilePlus } from '@tabler/icons-react'
import { inferSchema } from '@/lib/json-studio/convert'
import { pathOf } from '@/lib/json-studio/diff'
import { parseDocument, type ParseResult } from '@/lib/json-studio/stats'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export interface SchemaProblem {
  /** Path of the failing value. */
  at: string
  message: string
}

export interface SchemaValidation {
  /** The chosen document is not a usable schema; holds the validator's reason, if any. */
  badSchema: string | true | null
  /** Null until a schema is chosen and the document parses. */
  problems: SchemaProblem[] | null
}

type Factory = (options: { schema: Record<string, unknown> }) => Validator

/**
 * Validates the document against a schema held in another open document. It
 * lives above the Schema view so problems stay marked while other views are open.
 */
export function useSchemaValidation(parsed: ParseResult, schemaText: string | undefined): SchemaValidation {
  const [factory, setFactory] = useState<Factory | null>(null)
  const wanted = schemaText !== undefined

  // Ajv ships inside vanilla-jsoneditor, which is its own lazy chunk.
  useEffect(() => {
    if (!wanted) return
    let live = true
    void import('vanilla-jsoneditor').then((m) => live && setFactory(() => m.createAjvValidator as Factory))
    return () => {
      live = false
    }
  }, [wanted])

  const validator = useMemo((): { run: Validator } | { bad: string | true } | null => {
    if (!factory || schemaText === undefined) return null
    const schema = parseDocument(schemaText)
    if (!schema.ok || typeof schema.value !== 'object' || schema.value === null) return { bad: true }
    try {
      // ponytail: the bundled Ajv knows draft-07 only, so the `$schema` line is
      // dropped rather than rejected. Draft 2020-12-only keywords are ignored.
      const { $schema: _draft, ...rest } = schema.value as Record<string, unknown>
      void _draft
      return { run: factory({ schema: rest }) }
    } catch (e) {
      return { bad: e instanceof Error ? e.message : String(e) }
    }
  }, [factory, schemaText])

  return useMemo(() => {
    if (validator && 'bad' in validator) return { badSchema: validator.bad, problems: null }
    if (!validator || !parsed.ok) return { badSchema: null, problems: null }
    return {
      badSchema: null,
      problems: validator.run(parsed.value).map((e) => ({ at: pathOf(parsed.value, e.path), message: e.message })),
    }
  }, [validator, parsed])
}

interface SchemaLensProps {
  parsed: ParseResult
  docName: string
  /** The other open documents; one of them holds the schema. */
  others: { id: string; name: string; text: string }[]
  schemaDocId: string | null
  onSchemaDocId: (id: string) => void
  onOpenDoc: (name: string, text: string) => void
  validation: SchemaValidation
  onSelect: (path: string) => void
}

export function SchemaLens({ parsed, docName, others, schemaDocId, onSchemaDocId, onOpenDoc, validation, onSelect }: SchemaLensProps) {
  const t = useTranslations('JsonStudio')
  const schemaDoc = others.find((d) => d.id === schemaDocId)
  const { badSchema, problems } = validation

  const generate = () => {
    if (parsed.ok) onOpenDoc(`${docName}.schema.json`, JSON.stringify(inferSchema(parsed.value), null, 2))
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 border-b border-border px-2 py-1">
        <Select value={schemaDoc?.id ?? ''} onValueChange={onSchemaDocId}>
          <SelectTrigger className="h-8 w-auto max-w-[240px] gap-1 text-xs" disabled={!others.length} aria-label={t('schema.pick')}>
            <SelectValue placeholder={t('schema.pick')} />
          </SelectTrigger>
          <SelectContent>
            {others.map((d) => (
              <SelectItem key={d.id} value={d.id} className="text-xs">
                {d.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-[11px] text-muted-foreground">{t('schema.draft')}</span>
        <Button variant="secondary" size="sm" className="ml-auto h-8 px-2 text-xs" disabled={!parsed.ok} onClick={generate}>
          <IconFilePlus className="mr-1 h-3.5 w-3.5" />
          {t('schema.generate')}
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {badSchema ? (
          <div className="p-6 text-center text-sm text-destructive">
            {t('schema.badSchema')}
            {badSchema === true ? '' : `: ${badSchema}`}
          </div>
        ) : problems === null ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
            {parsed.ok === false ? t('toastInvalidJson') : t('schema.hint')}
          </div>
        ) : problems.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-primary">
            <IconCircleCheck className="h-6 w-6" />
            {t('schema.valid')}
          </div>
        ) : (
          <>
            <div className="border-b border-border px-3 py-1.5 text-[11px] text-destructive">
              {t('schema.errors', { count: problems.length })}
            </div>
            <ul className="py-1">
              {problems.map((p, i) => (
                <li key={i}>
                  <button
                    className="flex w-full flex-col gap-0.5 px-3 py-1.5 text-left hover:bg-foreground/[0.04]"
                    onClick={() => onSelect(p.at)}
                  >
                    <span className="font-mono text-[11px] text-muted-foreground">{p.at}</span>
                    <span className="text-xs">{p.message}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}
