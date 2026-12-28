'use client'

import { useState } from 'react'
import { Check } from 'lucide-react'
import { CopyCommand } from '@/components/copy-command'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { command, isIn, LINEUP, LineupModel, tooOld } from '@/lib/local-lineup'
import { fit, gigabytes, LOCAL_SERVERS, LocalServer, LocalServerId, LocalServers, TIGHT, tokens, TOO_BIG } from '@/lib/local-models'
import { providerName } from '@/lib/providers/directory'
import { cn } from '@/lib/utils'

function Entry({ id, server, entry }: { id: LocalServerId; server: LocalServer; entry: LineupModel }) {
  const installed = server.models.some((m) => isIn(id, entry, m))
  const { gb, vision } = entry[id]
  const room = fit(gb * 1e9, server.graphicsBytes)
  return (
    <li className="space-y-1.5 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium">{entry.name}</span>
        {installed && <span className="flex items-center gap-1 text-xs"><Check className="h-3.5 w-3.5 text-ring" />Installed</span>}
      </div>
      <p className="text-xs text-muted-foreground">
        {gigabytes(gb * 1e9)}, can remember up to {tokens(entry.context)} tokens{vision && ', sees pictures'}
      </p>
      {!installed && <CopyCommand command={command(id, entry)} />}
      {!installed && tooOld(id, entry, server) && (
        <p className="text-xs">Needs Ollama {entry.ollama.needs} or newer.</p>
      )}
      {!installed && id === 'ollama' && entry.ollama.macs && <p className="text-xs">Ollama has only promised this one for Macs so far.</p>}
      {room !== 'yes' && room && <p className="text-xs">{room === 'no' ? TOO_BIG : TIGHT}.</p>}
    </li>
  )
}

// Which of the recommended local models are here, and how to get the others
export function LocalLineup({ servers, onLookAgain }: { servers: LocalServers | null; onLookAgain: () => Promise<unknown> }) {
  const [chosen, setChosen] = useState<LocalServerId | null>(null)
  const [looking, setLooking] = useState(false)
  const up = LOCAL_SERVERS.filter((id) => servers?.[id].up)
  const id = chosen && up.includes(chosen) ? chosen : up[0]
  const server = id && servers?.[id]

  const has = (entry: LineupModel) => server!.models.some((m) => isIn(id, entry, m))
  const big = (entry: LineupModel) => ['maybe', 'no'].includes(fit(entry[id].gb * 1e9, server!.graphicsBytes) ?? '')
  const shown = server ? [...LINEUP.filter(has), ...LINEUP.filter((e) => !has(e) && !big(e))] : []
  const bigger = server ? LINEUP.filter((e) => !has(e) && big(e)) : []

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Local models worth having</CardTitle>
          <Button
            variant="outline" size="sm" disabled={looking || !servers}
            onClick={async () => { setLooking(true); await onLookAgain(); setLooking(false) }}
          >
            {looking ? 'Looking' : 'Look again'}
          </Button>
        </div>
        <CardDescription>
          They run on your own computer, for free. To add one, copy its command into a terminal. All of them think and use tools.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!servers && <p className="text-sm text-muted-foreground">Looking for Ollama and LM Studio</p>}
        {servers && !server && (
          <p className="text-sm text-muted-foreground">
            Neither Ollama nor LM Studio answered. Start one of them, or set its address above and test it, then look again.
          </p>
        )}
        {server && (
          <>
            {up.length > 1 && (
              <div role="radiogroup" aria-label="Where to run them" className="flex gap-2">
                {up.map((s) => (
                  <button
                    key={s} type="button" role="radio" aria-checked={s === id} onClick={() => setChosen(s)}
                    className={cn('rounded-full border px-3.5 py-1.5 text-sm', s === id ? 'border-ring bg-accent' : 'hover:border-input')}
                  >
                    {providerName(s)}
                  </button>
                ))}
              </div>
            )}
            {id === 'ollama' && LINEUP.some((e) => !has(e) && tooOld(id, e, server)) && (
              <p className="text-sm">
                This is Ollama {server.version}, which is too old for {LINEUP.every((e) => tooOld(id, e, server)) ? 'all' : 'some'} of these.
                Update it first, from{' '}
                <a href="https://ollama.com/download" target="_blank" rel="noreferrer" className="underline underline-offset-4">ollama.com</a>.
              </p>
            )}
            <ul className="divide-y">
              {shown.map((entry) => <Entry key={entry.name} id={id} server={server} entry={entry} />)}
            </ul>
            {bigger.length > 0 && (
              <details>
                <summary className="cursor-pointer py-1 text-sm text-muted-foreground hover:text-foreground">
                  {bigger.length} bigger ones, for more graphics memory than this computer has to spare
                </summary>
                <ul className="divide-y">
                  {bigger.map((entry) => <Entry key={entry.name} id={id} server={server} entry={entry} />)}
                </ul>
              </details>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
