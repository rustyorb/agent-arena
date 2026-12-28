'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { link } from '@/components/dynamics/words'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { connectedModels } from '@/lib/connected-models'
import type { Reading } from '@/lib/measure'
import { dollars, priceOf } from '@/lib/pricing'
import { isAgent, isLocal, providerName } from '@/lib/providers/directory'
import { reads, suggestReader } from '@/lib/suggest'
import type { Arena } from '@/lib/use-arena'

const LAST = 'agent-arena-dynamics' // what was picked last, for the next chat
const select = 'h-10 w-full rounded-md border border-input bg-background px-2 text-sm'

const stored = (key: string) => {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}') ?? {}
  } catch {
    return {}
  }
}

const split = (id: string) => [id.slice(0, id.indexOf('/')), id.slice(id.indexOf('/') + 1)]
const modelName = (id: string) => split(id)[1].split('/').pop()!.replace(/:latest$/, '')

// What a hundred turns come to. A turn is read with a few earlier ones.
function costNote(provider: string, model: string) {
  if (isAgent(provider)) return 'Runs on your plan. Slow for this, so the charts will lag behind.'
  if (isLocal(provider)) return 'Free. A small local model is good at spotting who caves, less so at telling where someone stands.'
  const price = priceOf(provider, model)
  if (!price) return 'Its price isn’t known here. A hundred turns are roughly 250,000 tokens to read.'
  return `Roughly ${dollars((2500 * price.input + 150 * price.output) / 1e4)} for every hundred turns.`
}

export function Setup({ arena, reading }: { arena: Arena; reading: Reading }) {
  const { labelModel, embedModel, busy, waiting, trouble, coarse } = reading
  const on = Boolean(labelModel || embedModel)
  const [changing, setChanging] = useState(false)
  if (!on || changing) return <Choose arena={arena} reading={reading} onDone={changing ? () => setChanging(false) : undefined} />

  const again = <button type="button" className={link} onClick={() => arena.send({ action: 'measure' })}>Try again</button>
  return (
    <section className="space-y-3 text-sm text-muted-foreground">
      {labelModel && reading.proposition !== null && <Statement key={reading.proposition} arena={arena} statement={reading.proposition} />}
      <p>
        {labelModel && <>Read by {modelName(labelModel)}. </>}
        {embedModel && <>Sentences compared by {modelName(embedModel)}. </>}
        <button type="button" className={link} onClick={() => setChanging(true)}>Change</button>
      </p>
      <div role="status" className="space-y-1 empty:hidden">
        {busy && <p>{waiting ? `Reading along. ${waiting === 1 ? 'One turn' : `${waiting} turns`} to go.` : 'Reading along.'}</p>}
        {!busy && trouble.labels && <p>Some turns haven’t been read. {trouble.labels} {again}</p>}
        {!busy && trouble.sentences && <p>The sentences haven’t all been compared. {trouble.sentences} {again}</p>}
        {!busy && !trouble.labels && waiting > 0 && arena.turns > 0 && <p>{waiting === 1 ? 'One turn hasn’t' : `${waiting} turns haven’t`} been read. {again}</p>}
        {coarse && <p>{modelName(embedModel!)} can’t tell a rewording from another point on the same topic, so nothing is marked as repeated. Pick another model for that.</p>}
      </div>
      {arena.turns === 0 && <p>Nobody has said anything yet. The charts fill in as they talk.</p>}
    </section>
  )
}

function Choose({ arena, reading, onDone }: { arena: Arena; reading: Reading; onDone?: () => void }) {
  const [connected] = useState(() => connectedModels().map((p) => ({ ...p, models: p.models.filter((m) => reads(m.id)) })).filter((p) => p.models.length))
  const [label, setLabel] = useState<string>(() => reading.labelModel ?? (onDone ? '' : stored(LAST).labelModel ?? suggestReader(connected) ?? ''))
  const [embedders, setEmbedders] = useState<string[] | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    fetch('/api/embedders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiUrls: stored('agent-arena-urls') }) })
      .then((res) => res.json()).then(setEmbedders).catch(() => setEmbedders([]))
  }, [])
  const known = embedders ?? []
  const last = stored(LAST).embedModel
  // Until something else is picked: what it has, or for a new chat the usual one
  const embedder = picked ?? reading.embedModel ?? (onDone ? '' : known.includes(last) ? last : known[0] ?? '')

  const [provider, model] = split(label)
  const models = connected.find((p) => p.provider === provider)?.models ?? []

  const start = async () => {
    const choice = { labelModel: label || null, embedModel: embedder || null }
    setStarting(true)
    if (await arena.send({ action: 'measure', ...choice })) {
      if (label || embedder) localStorage.setItem(LAST, JSON.stringify(choice))
      onDone?.()
    }
    setStarting(false)
  }

  return (
    <section className="max-w-xl space-y-5">
      {!onDone && (
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">See how this conversation moves</h2>
          <p className="text-sm text-muted-foreground">
            A small model reads along and notes where everyone stands, who gives way, and who only repeats what was said before. It runs in the background, so nobody has to wait for it.
          </p>
        </div>
      )}
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); start() }}>
        <div className="space-y-1.5">
          <label htmlFor="reader" className="text-sm font-semibold">Who reads along</label>
          {connected.length === 0 && !label ? (
            <p className="text-sm text-muted-foreground">No models are connected in this browser. <Link href="/settings" className={link}>Connect one in Settings</Link>, then come back.</p>
          ) : (
            <>
              <select
                id="reader" className={select} value={provider}
                onChange={(e) => {
                  const offer = connected.filter((p) => p.provider === e.target.value)
                  setLabel(offer.length ? suggestReader(offer) ?? `${e.target.value}/${offer[0].models[0].id}` : '')
                }}
              >
                <option value="">Nobody</option>
                {provider && !connected.some((p) => p.provider === provider) && <option value={provider}>{providerName(provider)}</option>}
                {connected.map((p) => <option key={p.provider} value={p.provider}>{p.name}</option>)}
              </select>
              {provider && (
                <select aria-label="Model" className={select} value={model} onChange={(e) => setLabel(`${provider}/${e.target.value}`)}>
                  {!models.some((m) => m.id === model) && <option value={model}>{model}</option>}
                  {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              )}
              <p className="text-xs text-muted-foreground">{provider ? costNote(provider, model) : 'Without a reader there’s nothing on where people stand.'}</p>
            </>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="embedder" className="text-sm font-semibold">What compares their sentences</label>
          <select id="embedder" className={select} value={embedder} onChange={(e) => setPicked(e.target.value)}>
            <option value="">Nothing</option>
            {embedder && !known.includes(embedder) && <option value={embedder}>{modelName(embedder)}</option>}
            {known.map((id) => <option key={id} value={id}>{modelName(id)}, on {providerName(split(id)[0])}</option>)}
          </select>
          <p className="text-xs text-muted-foreground">
            {embedders === null ? 'Looking for models on Ollama and LM Studio.'
              : known.length ? 'Finds what was said before in other words. Free, and stays on your own computers.'
              : <>None found on Ollama or LM Studio. To get one, run <code className="rounded bg-muted px-1 py-0.5">ollama pull nomic-embed-text-v2-moe</code> and open this page again.</>}
          </p>
        </div>

        {onDone && !label && !embedder && <p className="text-sm text-muted-foreground">This hides the charts. Pick the same models again and they come back.</p>}
        <div className="flex gap-2">
          <Button type="submit" disabled={starting || (!onDone && (embedders === null || (!label && !embedder)))}>{onDone ? 'Save' : 'Start reading along'}</Button>
          {onDone && <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>}
        </div>
      </form>
    </section>
  )
}

// What stances are measured against
function Statement({ arena, statement }: { arena: Arena; statement: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) {
    return (
      <div>
        {statement ? <h2 className="text-lg font-semibold text-foreground">For or against: {statement}</h2> : <p>This topic isn’t something to be for or against, so there’s nothing on where people stand.</p>}
        <button type="button" className={link} onClick={() => setDraft(statement)}>{statement ? 'Change the statement' : 'Add a statement'}</button>
      </div>
    )
  }
  return (
    <form
      className="max-w-xl space-y-2"
      onSubmit={async (e) => { e.preventDefault(); if (await arena.send({ action: 'measure', proposition: draft })) setDraft(null) }}
    >
      <Textarea autoFocus rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Statement to be for or against" placeholder="A hot dog is a sandwich." />
      <p className="text-xs">Something people can be for or against. Every turn is read again with it.</p>
      <div className="flex gap-2">
        <Button size="sm" type="submit">Save</Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
      </div>
    </form>
  )
}
