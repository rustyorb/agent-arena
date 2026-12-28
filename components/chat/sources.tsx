'use client'

import { Fragment, useState, type ReactNode } from 'react'
import type { Lookup, Source } from '@/lib/providers/types'
import { pieces, siteOf } from '@/lib/sources'

// Pages found by a model, so nothing about this app goes along to them
const outside = { target: '_blank', rel: 'noopener noreferrer nofollow' } as const

// A message with its [n] and links made clickable. `rest` renders the plain
// text in between.
export function withLinks(text: string, sources: Source[], typing: boolean | undefined, rest: (plain: string) => ReactNode): ReactNode {
  return pieces(text, sources).map((piece, i) => {
    if ('text' in piece) return <Fragment key={i}>{rest(piece.text)}</Fragment>
    if ('cite' in piece) {
      const source = sources[piece.cite - 1]
      return <a key={i} href={source.url} {...outside} title={source.title || siteOf(source.url)} className="mx-px text-[0.8em] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">[{piece.cite}]</a>
    }
    // While it's being written, nobody knows yet which links check out
    return (
      <Fragment key={i}>
        <a href={piece.url} {...outside} className="underline decoration-dotted underline-offset-2">{piece.label}</a>
        {!typing && <span title="They wrote this address themselves. It may not exist, or not say this." className="ml-1 text-[0.75em] text-muted-foreground">(unverified)</span>}
      </Fragment>
    )
  })
}

const FEW = 4

export function SourceRow({ sources }: { sources: Source[] }) {
  const [all, setAll] = useState(false)
  if (!sources.length) return null
  const more = sources.length - FEW
  return (
    <ul aria-label="Sources" className="mt-2 flex flex-wrap gap-1.5 text-xs">
      {sources.slice(0, all ? undefined : FEW).map((s, i) => (
        <li key={s.url} className="min-w-0 max-w-full">
          <a href={s.url} {...outside} title={[s.title, s.quote && `“${s.quote}”`].filter(Boolean).join('\n')} className="flex max-w-[15rem] items-baseline gap-1.5 rounded-full border border-foreground/15 px-2.5 py-1 text-muted-foreground hover:border-foreground/30 hover:text-foreground">
            <span className="tabular-nums">{i + 1}</span><span className="truncate">{siteOf(s.url)}</span>
          </a>
        </li>
      ))}
      {!all && more > 0 && (
        <li><button type="button" onClick={() => setAll(true)} className="rounded-full px-2 py-1 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">{more} more</button></li>
      )}
    </ul>
  )
}

const place = (l: Lookup) => (l.kind === 'web' ? 'the web' : l.name.split(':')[0])

// One quiet line: what they're looking up now, or afterwards, what they did
export function Lookups({ lookups, typing }: { lookups: Lookup[]; typing?: boolean }) {
  if (!lookups.length) return null
  const now = typing && lookups.findLast((l) => l.status === 'running')
  if (now) {
    return <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{now.kind === 'web' ? 'Searching the web' : `Looking in ${place(now)}`}{now.query && ` for “${now.query}”`}</p>
  }
  if (typing) return null
  const done = lookups.filter((l) => l.status === 'done')
  // A wrong turn on the way to an answer isn't news. Getting nowhere is.
  const stuck = lookups.filter((l, i) => l.status === 'failed'
    && !done.some((d) => place(d) === place(l)) && lookups.findIndex((x) => place(x) === place(l)) === i)
  return (
    <div className="mt-1.5 space-y-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
      {done.length > 0 && (
        <details>
          <summary className="cursor-pointer list-none underline-offset-2 hover:text-foreground hover:underline [&::-webkit-details-marker]:hidden">
            {done.length === 1 ? 'Looked something up' : `Looked up ${done.length} things`}
          </summary>
          <ul className="mt-1 space-y-0.5">
            {lookups.filter((l) => !stuck.includes(l)).map((l) => (
              <li key={l.id}>{l.kind === 'web' ? 'Web' : l.name}{l.query && `: ${l.query}`}{l.status === 'failed' && ' (didn’t work)'}</li>
            ))}
          </ul>
        </details>
      )}
      {stuck.map((l) => <p key={l.id}>Couldn’t look {l.id === 'no-tools' ? 'anything up' : l.kind === 'web' ? 'on the web' : `in ${place(l)}`}. {l.note}</p>)}
    </div>
  )
}
