'use client'

import { useState, type CSSProperties } from 'react'
import type { Arena } from '@/lib/use-arena'
import { looksLikeAsciiArt } from '@/lib/ascii-art'
import { Controls } from './controls'
import { shortModel, utterances } from './shared'

// Everybody at once. Whoever has the floor becomes the red block.
export function Wall({ arena }: { arena: Arena }) {
  const { conversation, cast, turns, cap, judge, scoreboard } = arena
  const all = utterances(arena)
  const [pinned, setPinned] = useState<string | null>(null)
  const found = all.findIndex((u) => u.id === pinned)
  const at = found >= 0 ? found : all.length - 1
  const seen = all.slice(0, at + 1)
  const floor = all[at]

  // As square a grid as the cast allows, with the speaker's row and column widened
  const cols = Math.ceil(Math.sqrt(cast.length))
  const rows = Math.ceil(cast.length / cols)
  const seat = floor?.kind === 'voice' ? floor.seat : -1
  const track = (n: number, big: number) =>
    Array.from({ length: n }, (_, i) => (i === big ? '1.75fr' : '1fr')).join(' ')
  const grid = {
    '--cols': track(cols, seat < 0 ? -1 : seat % cols),
    '--rows': track(rows, seat < 0 ? -1 : Math.floor(seat / cols)),
  } as CSSProperties
  const verdict = seen.findLast((u) => u.kind === 'judge')
  const aside = floor?.kind === 'human' ? floor : undefined

  return (
    <div className="wall">
      <aside>
        <h1>{conversation?.topic}</h1>
        <div className="wall-count"><b>{turns}</b><span>turns taken, stops at {cap}</span></div>

        {scoreboard && (
          <div className="wall-scores">
            <h2>{judge?.name} has the scores</h2>
            {cast.map((p) => {
              const total = scoreboard.totals[p.id]?.total ?? 0
              const best = Math.max(1, ...Object.values(scoreboard.totals).map((t) => t.total))
              return (
                <div key={p.id}><span>{p.name}</span><i style={{ width: `${(total / best) * 100}%` }} /><b>{total}</b></div>
              )
            })}
            {verdict && <p>{verdict.content}</p>}
          </div>
        )}

        <nav className="wall-code" aria-label="Turns">
          {all.map((u, i) => (
            <button
              key={u.id} type="button" data-on={i === at} data-past={i <= at}
              style={{ flexGrow: Math.max(80, u.content.length) }}
              aria-label={`Turn ${i + 1}, ${u.name}`} title={u.name}
              onClick={() => setPinned(i === all.length - 1 ? null : u.id)}
            />
          ))}
        </nav>
        {pinned && found >= 0 && (
          <button type="button" className="wall-latest" onClick={() => setPinned(null)}>Back to the latest</button>
        )}
      </aside>

      <main style={grid}>
        {cast.map((p, i) => {
          const last = seen.findLast((u) => u.personaId === p.id && u.kind === 'voice')
          return (
            <section key={p.id} data-floor={i === seat} style={{ '--span': i === cast.length - 1 ? cols * rows - cast.length + 1 : 1 } as CSSProperties}>
              <h2>{p.name}</h2>
              <small>{shortModel(p.model)}</small>
              <p className={last && looksLikeAsciiArt(last.content) ? 'is-art' : undefined}>
                {last?.content || (last?.live ? '' : 'Hasn’t spoken yet.')}
              </p>
            </section>
          )
        })}
        {aside && (
          <div className="wall-aside" role="status"><b>{aside.name}</b><p>{aside.content}</p></div>
        )}
      </main>
      <Controls arena={arena} />
    </div>
  )
}
