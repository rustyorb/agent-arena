'use client'

import type { ReactNode } from 'react'
import { Face, seatClass } from '@/components/chat/face'
import type { About } from '@/components/dynamics/details'
import { percent, STANCE } from '@/components/dynamics/words'
import type { Dynamics, Turn } from '@/lib/dynamics'
import type { CastMember } from '@/lib/use-arena'
import { cn } from '@/lib/utils'

const GUTTER = 44 // for the faces
const COLUMN = 34 // at least, so a finger can hit it

const describe = (t: Turn, i: number) =>
  [
    `Turn ${i + 1}, ${t.name}`,
    t.label && (t.label.stance === null ? 'off topic' : STANCE[t.label.stance].toLowerCase()),
    t.caved && 'caved',
    t.shares && `${percent(t.shares.new)} new`,
  ].filter(Boolean).join(', ')

// Every chart over the same turns, so that one tap explains a turn in all of them
export function Timeline({ reading, cast, labelled, compared, selected, onSelect, about }: {
  reading: Dynamics & { proposition: string | null }
  cast: CastMember[]
  labelled: boolean
  compared: boolean
  selected: string | null
  onSelect: (id: string) => void
  about: (topic: About) => void
}) {
  const { turns, people, agreement } = reading
  const at = turns.findIndex((t) => t.id === selected)
  const seat = (id: string) => cast.findIndex((p) => p.id === id)
  const stances = labelled && turns.some((t) => t.held !== null)
  const columns = { gridTemplateColumns: `repeat(${turns.length}, minmax(0, 1fr))` }

  const move = (e: React.KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    const next = turns[(at < 0 ? 0 : at) + by]
    if (!by || !next) return
    e.preventDefault()
    onSelect(next.id)
    e.currentTarget.querySelector<HTMLElement>(`[data-turn="${next.id}"]`)?.focus()
  }

  const head = (title: string, topic: About, hint: ReactNode) => (
    <div className="pointer-events-none sticky left-0 z-20 w-[100cqw] pb-2 pr-4 pt-6">
      <h2 className="font-semibold">{title}</h2>
      <p className="text-xs text-muted-foreground">
        {hint} <button type="button" onClick={() => about(topic)} className="pointer-events-auto underline underline-offset-2 hover:text-foreground">How this works</button>
      </p>
    </div>
  )
  const row = (label: ReactNode, height: number, children: ReactNode, key?: string) => (
    <div key={key} className="flex" style={{ height }}>
      <div className="sticky left-0 z-10 flex shrink-0 items-center bg-background" style={{ width: GUTTER }}>{label}</div>
      <div className="relative min-w-0 flex-1">{children}</div>
    </div>
  )
  const cells = (render: (t: Turn, i: number) => ReactNode) => (
    <div className="absolute inset-0 grid" style={columns}>
      {turns.map((t, i) => <div key={t.id} className={cn(seatClass(seat(t.personaId)), 'who relative')}>{render(t, i)}</div>)}
    </div>
  )

  return (
    <section className="[container-type:inline-size]" aria-label="Turn by turn">
      <div className="overflow-x-auto pb-2 [scrollbar-width:thin]">
        <div className="relative" style={{ minWidth: GUTTER + turns.length * COLUMN }}>
          {stances && (
            <>
              {head('Where they stand', 'stance', 'Up is for, down is against. Tap a turn to see why.')}
              {people.filter((p) => p.first !== null).map((p) => row(
                <Face avatar={cast[seat(p.personaId)]?.avatar} seat={seat(p.personaId)} className="h-7 w-7 text-sm" />, 62,
                <Lane turns={turns} personaId={p.personaId} seat={seat(p.personaId)} columns={columns} />, p.personaId
              ))}
            </>
          )}

          {stances && agreement && (
            <>
              {head('How much they agree', 'agreement', 'The top is everyone in the same place, the bottom as far apart as it goes.')}
              {row(null, 76, <Agreement turns={turns} from={agreement.fromTurn} />)}
            </>
          )}

          {labelled && (
            <>
              {head('Who gives way', 'giving', 'Taller means giving in further without a reason of their own.')}
              {row(null, 44, cells((t) => t.label && (
                <span className="absolute inset-x-0 bottom-0 flex flex-col-reverse items-center gap-0.5">
                  <i className="h-px w-3.5 bg-muted-foreground/50" />
                  {Array.from({ length: t.gaveWay }, (_, i) => <i key={i} className="h-2.5 w-3.5 rounded-[3px] bg-current" />)}
                </span>
              )))}
            </>
          )}

          {compared && (
            <>
              {head('New, or said before', 'words', <Legend />)}
              {row(null, 76, cells((t) => t.shares && (
                <span className="absolute inset-y-0 left-1/2 flex w-[60%] max-w-6 -translate-x-1/2 flex-col-reverse gap-0.5">
                  {KINDS.map(([kind, colour]) => t.shares![kind] > 0 && <i key={kind} className={cn('min-h-[3px] rounded-[3px]', colour)} style={{ flexGrow: t.shares![kind], flexBasis: 0 }} />)}
                </span>
              )))}
            </>
          )}

          {row(null, 34, cells((t, i) => (
            <span className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1 text-[11px] tabular-nums">
              <i className="h-1.5 w-1.5 rounded-full bg-current" /><span className="text-muted-foreground">{i + 1}</span>
            </span>
          )))}

          {/* One target per turn, over all the charts */}
          <div className="absolute inset-y-0 right-0 grid" style={{ left: GUTTER, ...columns }} onKeyDown={move}>
            {turns.map((t, i) => (
              <button
                key={t.id} type="button" data-turn={t.id} onClick={() => onSelect(t.id)} title={describe(t, i)} aria-label={describe(t, i)}
                aria-pressed={i === at} tabIndex={i === Math.max(0, at) ? 0 : -1}
                className={cn('rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring', i === at ? 'bg-foreground/10' : 'hover:bg-foreground/5')}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

export const KINDS = [
  ['new', 'bg-primary', 'New'],
  ['own', 'bg-muted-foreground/50', 'Repeats themselves'],
  ['echo', 'bg-foreground', 'Repeats someone else'],
] as const

function Legend() {
  return (
    <span className="mr-2 inline-flex flex-wrap gap-x-3">
      {KINDS.map(([kind, colour, name]) => <span key={kind} className="inline-flex items-center gap-1.5"><i className={cn('h-2.5 w-2.5 rounded-[3px]', colour)} />{name}</span>)}
    </span>
  )
}

const Line = ({ points, across, className }: { points: Array<[x: number, y: number]>; across: number; className: string }) => (
  <svg viewBox={`0 0 ${across} 1`} preserveAspectRatio="none" className={cn('absolute inset-0 h-full w-full overflow-visible', className)} aria-hidden>
    <polyline points={points.map((p) => p.join()).join(' ')} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
  </svg>
)

// Leaves room above and below for the marker and its label
const height = (stance: number) => 0.5 - (stance / 3) * 0.36

function Lane({ turns, personaId, seat, columns }: { turns: Turn[]; personaId: string; seat: number; columns: React.CSSProperties }) {
  const theirs = turns.flatMap((t, i) => (t.personaId === personaId && t.held !== null && t.label ? [{ t, i }] : []))
  return (
    <div className={cn(seatClass(seat), 'who absolute inset-0')}>
      <div className="absolute inset-x-0 top-1/2 border-t border-dashed" />
      <Line across={turns.length} points={theirs.map(({ t, i }) => [i + 0.5, height(t.held!)])} className="opacity-50" />
      <div className="absolute inset-0 grid" style={columns}>
        {theirs.map(({ t, i }) => (
          <span key={t.id} className="relative" style={{ gridColumn: i + 1, gridRow: 1 }}>
            <i
              className={cn(
                'absolute left-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-current ring-2 ring-background',
                t.label!.stance === null ? 'bg-background' : 'bg-current',
                t.caved && 'outline outline-2 outline-offset-[3px] outline-foreground'
              )}
              style={{ top: `${height(t.held!) * 100}%` }}
            />
            {t.caved && (
              <b className={cn('absolute left-1/2 -translate-x-1/2 text-[11px] font-semibold leading-none text-foreground', t.held! > 0 ? 'bottom-1' : 'top-1')}>caved</b>
            )}
          </span>
        ))}
      </div>
    </div>
  )
}

// Drawn from where the opening round was over: before that it only shows who had
// yet to speak
function Agreement({ turns, from }: { turns: Turn[]; from: number }) {
  const points = turns.flatMap((t, i): Array<[number, number]> => (t.agreement === null || i < from ? [] : [[i + 0.5, 0.12 + (1 - t.agreement) * 0.76]]))
  const ends = [points[0], points[points.length - 1]]
  return (
    <>
      <div className="absolute inset-x-0 top-[12%] border-t border-dashed" />
      <div className="absolute inset-x-0 bottom-[12%] border-t border-dashed" />
      <Line across={turns.length} points={points} className="text-foreground" />
      {ends.map(([x, y], i) => (
        <span key={i} className="absolute" style={{ left: `${(x / turns.length) * 100}%`, top: `${y * 100}%` }}>
          <i className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-2 ring-background" />
          {(i === 1 || points.length > 1) && (
            <b className={cn('absolute -translate-x-1/2 text-[11px] font-semibold tabular-nums', y > 0.5 ? 'bottom-2' : 'top-2')}>{percent(turns[Math.floor(x)].agreement!)}</b>
          )}
        </span>
      ))}
    </>
  )
}
