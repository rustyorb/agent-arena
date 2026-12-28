'use client'

import Link from 'next/link'
import { Shuffle } from 'lucide-react'
import { useState } from 'react'
import { ModelSelect } from '@/components/model-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { ConnectedProvider } from '@/lib/connected-models'
import type { LocalServers } from '@/lib/local-models'
import type { Matchup } from '@/lib/matchups'
import { mix, Pick, pickCustom } from '@/lib/pick-models'

// Who runs on what in a ready-made group, before it starts. Everybody gets a
// different model as far as there are enough.
export function MatchupCast({ matchup, providers, cloud, servers, busy, onStart, onClose }: {
  matchup: Matchup
  providers: ConnectedProvider[] // everything there is to choose from
  cloud: ConnectedProvider[] // of those, the vendors that can be used right now
  servers: LocalServers | null
  busy: boolean
  onStart: (picks: Pick[]) => void // the personas in order, then the judge
  onClose: () => void
}) {
  const people = [...matchup.personas, ...(matchup.judge ? [matchup.judge] : [])]
  const [round, setRound] = useState(0)
  const [changed, setChanged] = useState<Record<number, Pick>>({})
  const choices = mix(cloud, servers, pickCustom(providers))
  const picks = people.map((_, i) => changed[i] ?? choices[(i + round) % choices.length])

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{matchup.emoji} {matchup.title}</DialogTitle>
          <DialogDescription>
            {choices.length === 0 ? <>No models yet. Test a provider in <Link href="/settings" className="underline underline-offset-4">Settings</Link> first.</>
              : choices.length === 1 ? <>You have one model to choose from, so everyone shares it. Connect another in <Link href="/settings" className="underline underline-offset-4">Settings</Link> and they each get their own.</>
              : choices.length < people.length ? 'There aren’t enough models for everyone, so some share.'
              : 'Everyone gets a different model. Change any of them if you like.'}
          </DialogDescription>
        </DialogHeader>
        {choices.length > 0 && (
          <div className="space-y-4">
            {people.map((p, i) => (
              <ModelSelect
                key={i} id={`cast-${i}`} label={<>{p.avatar} {p.name}{p === matchup.judge && ', the judge'}</>}
                options={providers} servers={servers} value={picks[i]}
                onChange={(pick) => setChanged((prev) => ({ ...prev, [i]: pick }))}
              />
            ))}
          </div>
        )}
        <DialogFooter className="gap-2">
          {choices.length > 1 && (
            <Button type="button" variant="outline" onClick={() => { setChanged({}); setRound((n) => n + 1) }}>
              <Shuffle className="mr-2 h-4 w-4" />Shuffle
            </Button>
          )}
          <Button type="button" disabled={busy || choices.length === 0} onClick={() => onStart(picks)}>
            {busy ? 'Opening' : 'Start the chat'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
