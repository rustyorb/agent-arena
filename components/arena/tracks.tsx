'use client'

import { useEffect, useRef, useState } from 'react'
import type { Arena } from '@/lib/use-arena'
import { looksLikeAsciiArt } from '@/lib/ascii-art'
import { Controls } from './controls'
import { shortModel, utterances, Utterance } from './shared'

const PX_PER_CHAR = 0.24
const width = (u: Utterance) => Math.max(36, u.content.length * PX_PER_CHAR)

// The whole conversation's shape on top, its words underneath.
export function Tracks({ arena }: { arena: Arena }) {
  const { conversation, cast, judge, turns, cap, live, scoreboard } = arena
  const all = utterances(arena)
  const [picked, setPicked] = useState<string | null>(null)
  const lanesRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLDivElement>(null)

  let x = 0
  const clips = all.map((u) => {
    const clip = { u, left: x, width: width(u) }
    x += clip.width + 3
    return clip
  })
  const words = (u: Utterance) => u.content.split(/\s+/).filter(Boolean).length
  const spoken = all.filter((u) => u.kind === 'voice')
  const total = spoken.reduce((n, u) => n + words(u), 0) || 1

  const lanes = [
    ...cast.map((p, seat) => {
      const share = spoken.filter((u) => u.personaId === p.id).reduce((n, u) => n + words(u), 0) / total
      const score = scoreboard?.totals[p.id]?.total
      return {
        key: p.id, name: p.name, seat: String(seat % 6), detail: shortModel(p.model),
        figure: score ? `${score} pts` : `${Math.round(share * 100)}%`, mine: (u: Utterance) => u.personaId === p.id && u.kind === 'voice',
      }
    }),
    ...(judge ? [{ key: 'judge', name: judge.name, seat: 'judge', detail: 'judge', figure: '', mine: (u: Utterance) => u.kind === 'judge' }] : []),
    ...(all.some((u) => u.kind === 'human')
      ? [{ key: 'you', name: 'You', seat: 'human', detail: 'from the floor', figure: '', mine: (u: Utterance) => u.kind === 'human' }] : []),
  ]
  const seatOf = (u: Utterance) => (u.kind === 'voice' ? String(u.seat % 6) : u.kind)

  // Follow the newest turn
  const count = all.length
  const length = live?.content.length ?? 0
  useEffect(() => {
    lanesRef.current?.scrollTo({ left: 1e6 })
    textRef.current?.scrollTo({ top: 1e6 })
  }, [count, length, lanes.length])

  const pick = (id: string) => {
    setPicked(id)
    document.getElementById(`turn-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  return (
    <div className="tracks">
      <header>
        <h1>{conversation?.topic}</h1>
        <span>{turns} of {cap} turns</span>
      </header>

      <div className="tracks-arrange">
        <div className="tracks-heads">
          {lanes.map((l) => (
            <div key={l.key} data-seat={l.seat} data-live={live?.personaId === l.key}>
              <b>{l.name}</b><span>{l.figure}</span><small>{l.detail}</small>
            </div>
          ))}
        </div>
        <div className="tracks-lanes" ref={lanesRef}>
          <div style={{ width: x + 80 }}>
            {lanes.map((l) => (
              <div className="tracks-lane" key={l.key}>
                {clips.filter((c) => l.mine(c.u)).map(({ u, left, width }) => (
                  <button
                    key={u.id} type="button" data-seat={l.seat} data-on={picked === u.id} data-live={u.live}
                    style={{ left, width }} onClick={() => pick(u.id)} title={`${u.name}: read this turn`}
                  >
                    {u.content.slice(0, 160)}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="tracks-text" ref={textRef}>
        {all.length === 0 && <p className="tracks-empty">Nobody has spoken yet. Take the first turn.</p>}
        {all.map((u) => (
          <article key={u.id} id={`turn-${u.id}`} data-seat={seatOf(u)} data-on={picked === u.id}>
            <b>{u.name}</b>
            <p className={looksLikeAsciiArt(u.content) ? 'is-art' : undefined}>{u.content}{u.live && <i />}</p>
          </article>
        ))}
      </div>
      <Controls arena={arena} />
    </div>
  )
}
