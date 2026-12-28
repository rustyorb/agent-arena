import { Fragment } from 'react'
import { Check, CircleHelp, X } from 'lucide-react'
import { seatClass } from '@/components/chat/face'
import { siteOf } from '@/lib/sources'
import type { CastMember } from '@/lib/use-arena'
import { cn } from '@/lib/utils'
import { MARKS, RESULTS, type Verdict } from '@/lib/verdict'

const ICON = {
  holds_up: <Check className="h-4 w-4 text-primary dark:brightness-150" />,
  wrong: <X className="h-4 w-4 text-destructive dark:brightness-150" />,
  unclear: <CircleHelp className="h-4 w-4 text-muted-foreground" />,
}

// What the judge made of a round, and what turned out to be true
export function VerdictCard({ verdict, cast }: { verdict: Verdict; cast: CastMember[] }) {
  const { scores, line, claims, checkFailed, winner } = verdict
  const nameTag = (name: string, personaId = cast.find((p) => p.name === name)?.id) => (
    <b className={cn(seatClass(cast.findIndex((p) => p.id === personaId)), 'who font-semibold')}>{name}</b>
  )
  return (
    <div className="space-y-4 text-muted-foreground">
      {winner && <p className="text-base text-foreground">{nameTag(winner.name, winner.personaId)} <b className="font-semibold">wins.</b> {winner.statement}</p>}

      {scores.length > 0 && (
        <table className="w-full">
          <thead>
            <tr className="text-xs">
              <td />
              {MARKS.map((m) => <th key={m} scope="col" className="w-[68px] pb-1 text-right font-normal first-letter:uppercase">{m}</th>)}
            </tr>
          </thead>
          <tbody>
            {scores.map((s) => (
              <Fragment key={s.personaId}>
                <tr className="border-t">
                  <th scope="row" className="pr-2 pt-2 text-left font-normal">{nameTag(s.name, s.personaId)}</th>
                  {MARKS.map((m) => <td key={m} className="pt-2 text-right font-semibold tabular-nums text-foreground">{s[m]}</td>)}
                </tr>
                <tr><td colSpan={4} className="pb-2 [overflow-wrap:anywhere]">{s.quip}</td></tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      {line && <p className="text-foreground">{line}</p>}

      {claims && (
        <section>
          <h4 className="font-semibold text-foreground">{claims.length ? 'Looked up' : 'Looked for claims to check, and found none worth it.'}</h4>
          <ul className="mt-1 space-y-2">
            {claims.map((c, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-0.5 shrink-0">{ICON[c.result]}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {nameTag(c.name)}: {c.claim.replace(/[.!?\s]+$/, '')}. <span className="text-foreground">{RESULTS[c.result]}.</span>{' '}
                  {c.url && <a href={c.url} target="_blank" rel="noreferrer nofollow" className="underline underline-offset-2 hover:text-foreground">{c.title || siteOf(c.url)}</a>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {checkFailed && <p className="text-xs">Nothing could be looked up this time, so the claims weren’t checked.</p>}
    </div>
  )
}
