'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ModelNotes } from '@/components/model-notes'
import { connectedModels } from '@/lib/connected-models'
import { canThink, effortNote, findLocal, optionName, withLive } from '@/lib/local-models'
import { useLocalServers } from '@/lib/use-local-servers'
import { providerName } from '@/lib/providers/directory'
import { EFFORTS } from '@/lib/providers/types'
import type { Arena, CastMember } from '@/lib/use-arena'
import { cn } from '@/lib/utils'

const select = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm'

// The parts of a persona worth changing mid-conversation. Takes effect on
// their next turn.
export function MemberForm({ arena, persona, onDone }: { arena: Arena; persona: CastMember; onDone: () => void }) {
  const [draft, setDraft] = useState(persona)
  const [known] = useState(connectedModels)
  const [servers] = useLocalServers()
  const providers = withLive(known, servers)
  const set = (what: Partial<CastMember>) => setDraft((prev) => ({ ...prev, ...what }))
  const models = providers.find((p) => p.provider === draft.provider)?.models ?? []
  const thinks = findLocal(servers, draft.provider, draft.model)?.thinks

  return (
    <form
      className="mt-3 space-y-3 rounded-xl border p-3"
      onSubmit={async (e) => {
        e.preventDefault()
        if (await arena.changePersona(persona, draft)) onDone()
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={`provider-${persona.id}`}>Runs on</Label>
        <select
          id={`provider-${persona.id}`} className={select} value={draft.provider}
          onChange={(e) => set({ provider: e.target.value, model: providers.find((p) => p.provider === e.target.value)!.models[0].id })}
        >
          {!providers.some((p) => p.provider === draft.provider) && <option value={draft.provider}>{providerName(draft.provider)}</option>}
          {providers.map((p) => <option key={p.provider} value={p.provider}>{p.name}</option>)}
        </select>
        <select aria-label="Model" className={select} value={draft.model} onChange={(e) => set({ model: e.target.value })}>
          {!models.some((m) => m.id === draft.model) && <option value={draft.model}>{draft.model}</option>}
          {models.map((m) => <option key={m.id} value={m.id}>{optionName(servers, draft.provider, m)}</option>)}
        </select>
        <ModelNotes servers={servers} provider={draft.provider} model={draft.model} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`effort-${persona.id}`}>Effort</Label>
        <select id={`effort-${persona.id}`} className={cn(select, 'disabled:opacity-50')} disabled={canThink(thinks) === false} value={draft.effort} onChange={(e) => set({ effort: e.target.value })}>
          {EFFORTS.map((level) => <option key={level} value={level}>{level}</option>)}
        </select>
        {effortNote(thinks) && <p className="text-xs text-muted-foreground">{effortNote(thinks)}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`prompt-${persona.id}`}>Personality</Label>
        <Textarea id={`prompt-${persona.id}`} rows={6} value={draft.systemPrompt} onChange={(e) => set({ systemPrompt: e.target.value })} />
      </div>
      <p className="text-xs text-muted-foreground">Counts from their next turn, in every chat {persona.name} is in.</p>
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!draft.systemPrompt.trim()}>Save</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}
