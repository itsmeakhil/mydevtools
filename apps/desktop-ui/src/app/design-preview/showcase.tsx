'use client'

import { useState, type ReactNode } from 'react'
import { useTheme } from 'next-themes'
import { useColorTheme } from '@/hooks/use-color-theme'
import { ACCENT_PRESETS } from '@/lib/accent-color'
import { AlertCircle, Check, ChevronDown, Info, Search, Settings2, TriangleAlert } from 'lucide-react'
import { ClientLayout } from '@/components/sidebar/client-layout'
import { getFoundationToolIcon } from '@/components/shell/tool-icons'
import { ToolPageHeader } from '@/components/tools/tool-page-header'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Skeleton } from '@/components/ui/skeleton'

const samples = [
  ['Terminal', 'terminal', 'system'],
  ['Notes', 'notes', 'writing'],
  ['JSON Formatter', 'json-formatter', 'code'],
  ['API Client', 'api-client', 'request'],
  ['Password Manager', 'password-manager', 'vault'],
  ['Data Explorer', 'data-explorer', 'data'],
] as const

const statuses = [
  { role: 'success', icon: Check, message: 'Collection saved' },
  { role: 'info', icon: Info, message: 'Only this workspace is affected' },
  { role: 'warning', icon: TriangleAlert, message: 'Unsaved changes' },
  { role: 'error', icon: AlertCircle, message: 'A collection name is required' },
] as const

function Specimen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3 border-t border-border pt-4">
      <h2 className="foundation-title">{title}</h2>
      {children}
    </section>
  )
}

export function FoundationShowcase() {
  const { theme, setTheme } = useTheme()
  const { colorTheme, setColorTheme } = useColorTheme()
  const [showMetadata, setShowMetadata] = useState(true)
  const [result, setResult] = useState('No sample action selected')

  return (
    <ClientLayout>
      <TooltipProvider delayDuration={300}>
        <div className="mx-auto grid w-full max-w-[75rem] gap-6 p-4 sm:p-6 lg:p-8">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="foundation-page-title">Component showcase</h1>
            <div className="flex flex-wrap items-center gap-2">
              <ToggleGroup type="single" value={theme ?? 'dark'} onValueChange={(value) => value && setTheme(value)} aria-label="Appearance" className="rounded-[var(--radius-group)] bg-muted p-0.5">
                <ToggleGroupItem value="light" className="h-7">Light</ToggleGroupItem>
                <ToggleGroupItem value="dark" className="h-7">Dark</ToggleGroupItem>
                <ToggleGroupItem value="system" className="h-7">System</ToggleGroupItem>
              </ToggleGroup>
              <Select value={colorTheme} onValueChange={setColorTheme}>
                <SelectTrigger className="w-32" aria-label="Accent color"><SelectValue /></SelectTrigger>
                <SelectContent position="popper">
                  {ACCENT_PRESETS.map(({ id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
                  {colorTheme.startsWith('#') && <SelectItem value={colorTheme}>Custom · {colorTheme}</SelectItem>}
                </SelectContent>
              </Select>
            </div>
          </header>

          <div className="grid gap-6 min-[1120px]:grid-cols-2">
            <Specimen title="Buttons and toolbar">
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => setResult('Collection saved')}>Save collection</Button>
                <Button variant="outline" onClick={() => setResult('Import selected')}>Import</Button>
                <Button variant="ghost" onClick={() => setResult('Reset selected')}>Reset</Button>
                <Button variant="destructive" onClick={() => setResult('Remove selected')}>Remove</Button>
                <Button disabled>Unavailable</Button>
                <Button disabled aria-busy="true">Saving…</Button>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-border px-2">
                <ToolPageHeader title="Request editor" description="Sample of the shared tool header" />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Request options" onClick={() => setResult('Options selected')}>
                      <Settings2 strokeWidth={1.65} aria-hidden />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Request options</TooltipContent>
                </Tooltip>
              </div>
            </Specimen>

            <Specimen title="Fields">
              <div className="grid gap-3 min-[575px]:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="showcase-name">Collection name</Label>
                  <Input id="showcase-name" placeholder="Release checks" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="showcase-filter">Filter requests</Label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute start-2.5 top-2 size-4 text-muted-foreground" strokeWidth={1.65} aria-hidden />
                    <Input id="showcase-filter" type="search" placeholder="Name or method" className="ps-8" />
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="showcase-invalid">Required field</Label>
                  <Input id="showcase-invalid" aria-invalid aria-describedby="showcase-error" />
                  <p id="showcase-error" className="text-xs text-destructive">Enter a collection name.</p>
                </div>
                <div className="grid content-start gap-1.5">
                  <Label htmlFor="showcase-disabled">Locked value</Label>
                  <Input id="showcase-disabled" value="Personal" disabled readOnly />
                </div>
              </div>
            </Specimen>

            <Specimen title="View controls">
              <Tabs defaultValue="request">
                <TabsList aria-label="Request workspace">
                  <TabsTrigger value="request">Request</TabsTrigger>
                  <TabsTrigger value="response">Response</TabsTrigger>
                  <TabsTrigger value="history" disabled>History</TabsTrigger>
                </TabsList>
                <TabsContent value="request">GET /v1/health</TabsContent>
                <TabsContent value="response">200 OK</TabsContent>
              </Tabs>
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <Checkbox id="showcase-check" defaultChecked />
                  <Label htmlFor="showcase-check">Include headers</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch id="showcase-switch" />
                  <Label htmlFor="showcase-switch">Wrap lines</Label>
                </div>
                <Select defaultValue="json">
                  <SelectTrigger className="w-32" aria-label="Output format"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="json">JSON</SelectItem>
                    <SelectItem value="text">Plain text</SelectItem>
                    <SelectItem value="xml" disabled>XML</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </Specimen>

            <Specimen title="Overlays">
              <div className="flex flex-wrap gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="outline">Actions <ChevronDown aria-hidden /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => setResult('Copied sample')}>Copy request</DropdownMenuItem>
                    <DropdownMenuItem disabled>Export selection</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuCheckboxItem checked={showMetadata} onCheckedChange={setShowMetadata}>Show metadata</DropdownMenuCheckboxItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <ContextMenu>
                  <ContextMenuTrigger asChild><Button variant="outline">Right-click request</Button></ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onSelect={() => setResult('Duplicated sample')}>Duplicate request</ContextMenuItem>
                    <ContextMenuItem disabled>Delete request</ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
                <Popover>
                  <PopoverTrigger asChild><Button variant="outline">Request details</Button></PopoverTrigger>
                  <PopoverContent align="start">
                    <h3 className="foundation-title">Health check</h3>
                    <p className="mt-1 text-muted-foreground">GET /v1/health</p>
                  </PopoverContent>
                </Popover>
                <Dialog>
                  <DialogTrigger asChild><Button variant="outline">New collection</Button></DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>New collection</DialogTitle>
                      <DialogDescription>Group related requests in your workspace.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-1.5">
                      <Label htmlFor="showcase-dialog-name">Name</Label>
                      <Input id="showcase-dialog-name" placeholder="Release checks" />
                    </div>
                    <DialogFooter>
                      <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                      <DialogClose asChild><Button onClick={() => setResult('Created sample collection')}>Create collection</Button></DialogClose>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
                <AlertDialog>
                  <AlertDialogTrigger asChild><Button variant="outline">Discard changes</Button></AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Discard sample changes?</AlertDialogTitle>
                      <AlertDialogDescription>Unsaved edits to this request will be lost.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep editing</AlertDialogCancel>
                      <AlertDialogAction className="border border-transparent bg-[hsl(var(--error-fill))] text-destructive hover:border-destructive hover:bg-[hsl(var(--error-fill))]" onClick={() => setResult('Discarded sample changes')}>Discard changes</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              <p role="status" className="text-muted-foreground">{result}</p>
            </Specimen>

            <Specimen title="Feedback">
              <div className="flex flex-wrap gap-2">
                {statuses.map(({ role, icon: Icon, message }) => (
                  <p key={role} className="flex items-center gap-1.5 rounded-[var(--radius-control)] px-2 py-1"
                    style={{ color: `hsl(var(--${role}-ink))`, backgroundColor: `hsl(var(--${role}-fill))` }}>
                    <Icon className="size-4" strokeWidth={1.65} aria-hidden />{message}
                  </p>
                ))}
              </div>
              <div role="status" aria-label="Loading request details" className="grid max-w-52 gap-2">
                <Skeleton className="h-3 w-32 motion-reduce:animate-none" />
                <Skeleton className="h-3 w-full motion-reduce:animate-none" />
              </div>
              <div className="max-w-sm space-y-1" aria-label="Empty state">
                <p className="font-semibold">No requests yet</p>
                <p className="text-muted-foreground">Create a request to start this collection.</p>
              </div>
            </Specimen>

            <Specimen title="Tool icons and scrolling">
              <div className="flex flex-wrap gap-3">
                {samples.map(([name, id, family]) => {
                  const Icon = getFoundationToolIcon(`/app/${id}`)
                  return (
                    <span key={id} title={name} className="grid size-9 place-items-center rounded-[var(--radius-group)]"
                      style={{ color: `hsl(var(--${family}-icon))`, backgroundColor: `hsl(var(--${family}-fill))` }}>
                      <Icon className="size-[22px]" /><span className="sr-only">{name}</span>
                    </span>
                  )
                })}
              </div>
              <ScrollArea type="always" className="h-28 rounded-[var(--radius-group)] border border-border bg-card" aria-label="Sample request list">
                {['GET /v1/health', 'GET /v1/projects', 'POST /v1/projects', 'GET /v1/releases', 'GET /v1/collections', 'GET /v1/status'].map((route) => (
                  <div key={route} className="border-b border-border px-3 py-2 font-mono">{route}</div>
                ))}
              </ScrollArea>
              <Label htmlFor="showcase-notes">Notes</Label>
              <Textarea id="showcase-notes" placeholder="Add a note for this request" />
            </Specimen>
          </div>
        </div>
      </TooltipProvider>
    </ClientLayout>
  )
}
