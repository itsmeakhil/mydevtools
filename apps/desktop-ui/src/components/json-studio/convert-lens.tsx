'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import { IconCopy, IconDownload, IconFilePlus, IconFileSpreadsheet } from '@tabler/icons-react'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { downloadFile } from '@/lib/desktop/save-file'
import { rowsToXlsxFile } from '@/lib/csv-excel-json-utils'
import { defineMdtThemes, mdtThemeName } from '@/lib/monaco-theme'
import {
  ConvertError,
  convertFromJson,
  TARGET_FILE,
  TARGETS,
  toRows,
  type Target,
} from '@/lib/json-studio/convert'
import type { ParseResult } from '@/lib/json-studio/stats'
import MonacoEditor from '@/components/lazy/LazyMonaco'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** Format names are the same in every language; the other two are translated. */
const NAMES: Partial<Record<Target, string>> = {
  yaml: 'YAML',
  xml: 'XML',
  csv: 'CSV',
  typescript: 'TypeScript',
  schema: 'JSON Schema',
}

interface ConvertLensProps {
  parsed: ParseResult
  docName: string
  onOpenDoc: (name: string, text: string) => void
}

export function ConvertLens({ parsed, docName, onOpenDoc }: ConvertLensProps) {
  const t = useTranslations('JsonStudio')
  const { resolvedTheme } = useTheme()
  const { copyToClipboard } = useCopyToClipboard()
  const [target, setTarget] = useState<Target>('yaml')

  const result = useMemo(() => {
    if (!parsed.ok) return null
    try {
      return { text: convertFromJson(parsed.value, target) }
    } catch (e) {
      return { error: e instanceof ConvertError ? t('convert.notTabular') : `${t('convert.failed')}: ${e instanceof Error ? e.message : e}` }
    }
  }, [parsed, target, t])

  const output = result && 'text' in result ? result.text : null
  const fileName = `${docName}.${TARGET_FILE[target].ext}`

  const exportExcel = async () => {
    if (!parsed.ok) return
    try {
      await rowsToXlsxFile(toRows(parsed.value), 'Sheet1', `${docName}.xlsx`)
    } catch (e) {
      toast.error(e instanceof ConvertError ? t('convert.notTabular') : t('convert.failed'))
    }
  }

  const action = (label: string, Icon: typeof IconCopy, onClick: () => void, disabled: boolean) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClick} disabled={disabled} aria-label={label}>
          <Icon className="h-4 w-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 flex-wrap items-center gap-1 border-b border-border px-2 py-1">
        <div className="flex flex-wrap items-center gap-0.5" role="tablist">
          {TARGETS.map((id) => (
            <Button
              key={id}
              role="tab"
              aria-selected={target === id}
              variant={target === id ? 'secondary' : 'ghost'}
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setTarget(id)}
            >
              {NAMES[id] ?? t(`convert.${id as 'string' | 'jsObject'}`)}
            </Button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {action(t('copy'), IconCopy, () => void copyToClipboard(output ?? '', { successMessage: t('toastCopied'), errorMessage: t('toastCopyFailed') }), output === null)}
          {action(t('saveFile'), IconDownload, () => downloadFile(output ?? '', fileName), output === null)}
          {action(t('convert.openAsDocument'), IconFilePlus, () => onOpenDoc(fileName, output ?? ''), output === null)}
          {action(t('convert.exportExcel'), IconFileSpreadsheet, () => void exportExcel(), !parsed.ok)}
        </div>
      </div>

      {output !== null && (target === 'xml' || target === 'csv') && (
        <div className="border-b border-border bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
          {t(target === 'xml' ? 'convert.lossyXml' : 'convert.lossyCsv')}
        </div>
      )}

      <div className="min-h-0 flex-1">
        {output !== null ? (
          <MonacoEditor
            height="100%"
            path="json-studio-convert-output"
            language={TARGET_FILE[target].language}
            value={output}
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
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
            {result && 'error' in result ? result.error : parsed.ok === false ? t('toastInvalidJson') : t('convert.empty')}
          </div>
        )}
      </div>
    </div>
  )
}
