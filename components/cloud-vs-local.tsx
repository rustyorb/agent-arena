'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { CopyCommand } from '@/components/copy-command'
import { ModelSelect } from '@/components/model-select'
import { Button } from '@/components/ui/button'
import type { ConnectedProvider } from '@/lib/connected-models'
import { command, suggest, tooOld } from '@/lib/local-lineup'
import { LOCAL_SERVERS, LocalServers } from '@/lib/local-models'
import { CLOUD_VS_LOCAL } from '@/lib/matchups'
import { isCloud, Pick, pickLocal, pickCloud } from '@/lib/pick-models'
import { providerName } from '@/lib/providers/directory'

const settings = <Link href="/settings" className="underline underline-offset-4">Settings</Link>

// What to do when there's no local model to put up
function NoLocal({ servers }: { servers: LocalServers }) {
  const id = LOCAL_SERVERS.find((s) => servers[s].up)
  if (!id) return <>Neither Ollama nor LM Studio answered. Start one of them, or set its address in {settings}.</>
  const entry = suggest(servers[id])
  return (
    <span className="block space-y-1.5">
      <span className="block">{providerName(id)} is running, but has no model that can chat yet. This one would suit this computer:</span>
      <CopyCommand command={command(id, entry)} />
      {tooOld(id, entry, servers[id]) && <span className="block">Update Ollama first. It needs {entry.ollama.needs}, and this one is {servers[id].version}.</span>}
    </span>
  )
}

export function CloudVsLocal({ providers, cloud, servers, busy, disabled, onStart }: {
  providers: ConnectedProvider[] // everything there is to choose from
  cloud: ConnectedProvider[] // of those, the vendors that can be used right now
  servers: LocalServers | null
  busy: boolean
  disabled: boolean
  onStart: (picks: { cloud: Pick; local: Pick }) => void
}) {
  const [changed, setChanged] = useState<{ cloud?: Pick; local?: Pick }>({})
  // Not on the first paint: the server doesn't know what this browser knows
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])

  const picks = { cloud: changed.cloud ?? pickCloud(cloud), local: changed.local ?? (servers ? pickLocal(servers) : undefined) }
  const looking = !ready || !servers

  return (
    <section aria-labelledby="cloud-vs-local" className="rounded-xl border p-4">
      <h3 id="cloud-vs-local" className="font-medium">{CLOUD_VS_LOCAL.emoji} {CLOUD_VS_LOCAL.title}</h3>
      <p className="mt-0.5 text-sm text-muted-foreground">{CLOUD_VS_LOCAL.description}</p>
      {looking ? (
        <p className="mt-3 text-sm text-muted-foreground">Looking for models</p>
      ) : (
        <>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {picks.cloud ? (
              <ModelSelect
                id="cloud-side" label="Cloud" options={cloud} servers={servers}
                value={picks.cloud} onChange={(pick) => setChanged((prev) => ({ ...prev, cloud: pick }))}
              />
            ) : (
              <div className="text-sm"><p className="font-medium">Cloud</p><p className="mt-0.5 text-muted-foreground">No cloud model yet. Add a vendor’s key in {settings} and test it.</p></div>
            )}
            {picks.local ? (
              <ModelSelect
                id="local-side" label="Local" options={providers.filter((p) => !isCloud(p.provider))} servers={servers}
                value={picks.local} onChange={(pick) => setChanged((prev) => ({ ...prev, local: pick }))}
              />
            ) : (
              <div className="min-w-0 text-sm"><p className="font-medium">Local</p><div className="mt-0.5 text-muted-foreground"><NoLocal servers={servers} /></div></div>
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button
              type="button" disabled={disabled || !picks.cloud || !picks.local}
              onClick={() => onStart({ cloud: picks.cloud!, local: picks.local! })}
            >
              {busy ? 'Opening' : 'Start this one'}
            </Button>
            {picks.cloud && picks.local && (
              <p className="text-xs text-muted-foreground">
                {changed.cloud || changed.local ? 'Only the cloud side costs money.' : 'Picked for you. Change either one if you like. Only the cloud side costs money.'}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  )
}
