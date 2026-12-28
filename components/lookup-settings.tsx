'use client'

import { useEffect, useState } from 'react'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { isAgent, isLocal, looksThingsUp, providerName, searchesItself } from '@/lib/providers/directory'
import { readList } from '@/lib/sources'
import { cn } from '@/lib/utils'

export interface LookupChoice {
  webSearch: boolean
  mcpServers: string | null // JSON array of names
}

interface Available { servers: string[]; problem?: string; webSearch: boolean }

const FEE: Record<string, string> = {
  anthropic: 'It costs about 1 cent per search, on top of the model.',
  openai: 'It costs about 1 cent per search, on top of the model.',
  xai: 'It costs about half a cent per search, on top of the model.',
  openrouter: 'It costs about 1 cent per search, on top of the model.',
}

// What a persona may look things up with before it speaks
export function LookupSettings({ provider, name, folder, value, onChange }: {
  provider: string; name: string; folder: string | null; value: LookupChoice; onChange: (choice: LookupChoice) => void
}) {
  const [available, setAvailable] = useState<Available | null>(null)
  useEffect(() => {
    fetch('/api/lookups').then((res) => res.json()).then(setAvailable).catch(() => {})
  }, [])

  if (!provider) return null
  if (!looksThingsUp(provider)) {
    return <p className="text-sm text-muted-foreground">{providerName(provider)} can’t search the web or use other tools here. It only talks.</p>
  }

  const own = searchesItself(provider)
  const canSearch = own || available?.webSearch
  const picked = readList<string>(value.mcpServers)
  const pick = (names: string[]) => onChange({ ...value, mcpServers: names.length ? JSON.stringify(names) : null })
  const known = available?.servers ?? []
  const privately = [...picked, ...(folder ? [folder] : [])]
  const who = name.trim() || 'this persona'

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor="webSearch">Can search the web</Label>
          <p className="text-xs text-muted-foreground">
            {own ? `Uses ${providerName(provider)}’s own search. ${isAgent(provider) ? 'It’s part of your plan.' : FEE[provider]}`
              : canSearch ? `Uses the search server this app is set up with.${isLocal(provider) ? ' Small models forget to look unless they’re told to, so it searches every turn. Some can’t at all.' : ''}`
              : available && 'This model needs a search server. Put the address of a SearXNG in SEARXNG_URL, in the .env file on the computer running this.'}
          </p>
        </div>
        <Switch
          id="webSearch" checked={value.webSearch} disabled={!canSearch && !value.webSearch}
          onCheckedChange={(webSearch) => onChange({ ...value, webSearch })}
        />
      </div>

      <div className="space-y-2" role="group" aria-labelledby="can-use">
        <Label id="can-use">Can use</Label>
        {(known.length > 0 || picked.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {[...new Set([...known, ...picked])].map((server) => {
              const on = picked.includes(server)
              return (
                <button
                  key={server} type="button" aria-pressed={on}
                  onClick={() => pick(on ? picked.filter((s) => s !== server) : [...picked, server])}
                  className={cn('min-h-9 rounded-full border px-3.5 py-1.5 text-sm', on ? 'border-ring bg-accent' : 'text-muted-foreground hover:border-input hover:text-foreground')}
                >
                  {server}{available && !known.includes(server) && ' (not set up any more)'}
                </button>
              )
            })}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {known.length > 0
            ? 'It looks in these when the conversation touches on them. It can read, and can’t change anything unless the list on the computer running this says so.' + (isLocal(provider) ? ' Small models do much better at this with more effort.' : '')
            : 'Your notes, files and the like, through MCP servers. None are set up: list them in mcp.json on the computer running this. mcp.example.json shows how.'}
          {available?.problem && ` ${available.problem}`}
        </p>
      </div>

      {value.webSearch && privately.length > 0 && (
        <p role="alert" className="rounded-xl border border-destructive/70 px-3.5 py-2.5 text-sm">
          <b className="font-semibold">This combination can leak what’s in {privately.join(' and ')}.</b> Web pages can hide instructions for models. One could get {who} to look something up in there and give it away in its next search. Safer: let one persona search the web, and another one use {privately.length > 1 ? 'the rest' : privately[0]}.
        </p>
      )}
    </div>
  )
}
