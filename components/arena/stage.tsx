'use client'

import { useEffect, useEffectEvent, useState, type CSSProperties } from 'react'
import type { Arena } from '@/lib/use-arena'
import { looksLikeAsciiArt } from '@/lib/ascii-art'
import { Controls } from './controls'
import { VOICE_COUNT } from './fonts'
import { isTyping, shortModel, utterances, LIVE_ID, Utterance } from './shared'

const voice = (seat: number): CSSProperties =>
  seat >= 0 ? { fontFamily: `var(--voice-${seat % VOICE_COUNT})` } : {}

// Short lines get to be loud
const sizeFor = (u: Utterance) => {
  const n = u.live ? 700 : u.content.length
  return n < 140 ? 60 : n < 280 ? 46 : n < 480 ? 37 : n < 760 ? 30 : n < 1050 ? 26 : 22
}

const lastSentence = (text: string) => text.trim().match(/[^.!?]+[.!?"”’)]*\s*$/)?.[0].trim() ?? text

// One voice at a time. Everyone has a place on the stage and a typeface.
export function Stage({ arena }: { arena: Arena }) {
  const { conversation, cast, turns, cap, scoreboard } = arena
  const all = utterances(arena)
  const [pinned, setPinned] = useState<string | null>(null) // null follows the newest
  const found = all.findIndex((u) => u.id === pinned)
  const at = found >= 0 ? found : all.length - 1
  const now = all[at]
  const before = all[at - 1]
  const speaking = all.at(-1)?.live ? all.at(-1) : undefined

  const go = (i: number) => setPinned(i >= all.length - 1 ? null : all[Math.max(0, i)]?.id ?? null)
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (isTyping(e.target)) return
    if (e.key === 'ArrowLeft') go(at - 1)
    if (e.key === 'ArrowRight') go(at + 1)
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  // 0 = far left, 1 = far right
  const place = (seat: number) => (seat < 0 || cast.length < 2 ? 0.5 : seat / (cast.length - 1))
  const placed = (seat: number) => ({ '--place': place(seat) }) as CSSProperties

  return (
    <div className="stage">
      <header>
        <h1>{conversation?.topic}</h1>
        <span>{turns} of {cap} turns</span>
      </header>

      <main key={now?.id === LIVE_ID ? 'live' : now?.id}>
        {before && (
          <p className="stage-before" style={{ ...voice(before.seat), ...placed(before.seat) }}>
            {lastSentence(before.content)}
          </p>
        )}
        {now ? (
          <blockquote
            aria-live="polite"
            data-kind={now.kind}
            className={looksLikeAsciiArt(now.content) ? 'stage-now is-art' : 'stage-now'}
            style={{ ...voice(now.seat), ...placed(now.seat), '--size': sizeFor(now) } as CSSProperties}
          >
            {now.kind !== 'voice' && <cite>{now.name}</cite>}
            {now.content}
            {now.live && <i className="stage-caret" />}
          </blockquote>
        ) : (
          <p className="stage-empty">Nobody has spoken yet. Take the first turn.</p>
        )}
      </main>

      <div className="stage-cast">
        {cast.map((p, seat) => {
          const score = scoreboard?.totals[p.id]?.total
          return (
            <button
              key={p.id} type="button" style={voice(seat)}
              data-on={now?.personaId === p.id} data-speaking={speaking?.personaId === p.id}
              title={`Go to ${p.name}'s latest turn`}
              onClick={() => { const i = all.findLastIndex((u) => u.personaId === p.id); if (i >= 0) go(i) }}
            >
              {p.name}
              <small>{shortModel(p.model)}{score ? `, ${score} points` : ''}</small>
            </button>
          )
        })}
      </div>

      <nav className="stage-scrub" aria-label="Turns">
        {all.map((u, i) => (
          <button
            key={u.id} type="button" data-on={i === at} data-kind={u.kind}
            style={{ flexGrow: Math.max(60, u.content.length) }}
            aria-label={`Turn ${i + 1}, ${u.name}`} title={u.name} onClick={() => go(i)}
          />
        ))}
      </nav>
      <Controls arena={arena} />
    </div>
  )
}
