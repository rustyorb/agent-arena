'use client'

import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { Face, seatClass } from '@/components/chat/face'
import { KINDS } from '@/components/dynamics/timeline'
import { link, percent, REPLY, STANCE, steps } from '@/components/dynamics/words'
import type { Part, Turn } from '@/lib/dynamics'
import type { Reading } from '@/lib/measure'
import type { ArenaMessage, CastMember } from '@/lib/use-arena'
import { cn } from '@/lib/utils'

export type About = 'stance' | 'agreement' | 'ground' | 'giving' | 'words' | 'echoes'
export type Subject = { turn: string } | { about: About } | { by: string; of: string }

const button = 'grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30'

// What a number or a turn is based on. Beside the charts, or over the bottom of
// a small screen.
export function Details({ reading, cast, messages, subject, show, onClose }: {
  reading: Reading
  cast: CastMember[]
  messages: ArenaMessage[]
  subject: Subject
  show: (what: Subject) => void
  onClose: () => void
}) {
  const { turns } = reading
  const at = 'turn' in subject ? turns.findIndex((t) => t.id === subject.turn) : -1
  const turn = turns[at]
  const go = (by: number) => turns[at + by] && show({ turn: turns[at + by].id })
  const seat = (id: string) => cast.findIndex((p) => p.id === id)
  const nameOf = (id: string) => reading.people.find((p) => p.personaId === id)?.name ?? 'You'

  return (
    <aside
      aria-label="What this is based on"
      className="fixed inset-x-0 bottom-0 z-30 flex max-h-[52dvh] flex-col rounded-t-2xl border-t bg-[--rail] text-sm shadow-2xl lg:static lg:max-h-none lg:w-[340px] lg:shrink-0 lg:rounded-none lg:border-l lg:border-t-0 lg:shadow-none"
    >
      <div className="flex shrink-0 items-center gap-1 border-b py-2 pl-4 pr-2">
        <h2 className="min-w-0 flex-1 truncate font-semibold">
          {turn ? <span className="flex items-center gap-2"><Face avatar={cast[seat(turn.personaId)]?.avatar} seat={seat(turn.personaId)} className="h-7 w-7 text-sm" /><span className="truncate">{turn.name}, turn {at + 1}</span></span>
            : 'about' in subject ? TITLES[subject.about]
            : 'by' in subject ? `${nameOf(subject.by)} repeating ${nameOf(subject.of)}` : 'That turn is gone'}
        </h2>
        {turn && (
          <>
            <button type="button" aria-label="Turn before" disabled={at === 0} onClick={() => go(-1)} className={button}><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" aria-label="Turn after" disabled={at === turns.length - 1} onClick={() => go(1)} className={button}><ChevronRight className="h-5 w-5" /></button>
          </>
        )}
        <button type="button" aria-label="Close" onClick={onClose} className={button}><X className="h-5 w-5" /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 [scrollbar-width:thin]">
        {turn && <OneTurn key={turn.id} reading={reading} turn={turn} seat={seat(turn.personaId)} content={messages.find((m) => m.id === turn.id)?.content} show={show} />}
        {'about' in subject && <Explained about={subject.about} reading={reading} show={show} />}
        {'by' in subject && turns.flatMap((t, i) => (t.personaId !== subject.by ? [] : (t.parts ?? []).filter((p) => p.kind === 'echo' && p.from!.personaId === subject.of).map((p) => (
          <Repeat key={t.id + p.text} part={p} reading={reading} show={show} said={<button type="button" className={link} onClick={() => show({ turn: t.id })}>Turn {i + 1}</button>} />
        ))))}
      </div>
    </aside>
  )
}

const Block = ({ title, value, children }: { title: string; value?: string; children?: ReactNode }) => (
  <section className="space-y-1.5">
    <h3 className="flex items-baseline justify-between gap-3 font-semibold">{title}{value && <span className="tabular-nums">{value}</span>}</h3>
    <div className="space-y-1.5 text-muted-foreground">{children}</div>
  </section>
)

const Quote = ({ children }: { children: ReactNode }) => <q className="block border-l-2 pl-3 text-foreground [quotes:none] [overflow-wrap:anywhere]">{children}</q>

function OneTurn({ reading, turn, seat, content, show }: { reading: Reading; turn: Turn; seat: number; content?: string; show: (what: Subject) => void }) {
  const { label, parts, shares, gaveWay, earned, held, moved } = turn
  const accepted = label?.reply === 'accepts_all' ? 2 : label?.reply === 'accepts_part' ? 1 : 0
  const repeats = parts?.filter((p) => p.kind !== 'new') ?? []
  return (
    <>
      {content && <p className={cn(seatClass(seat), 'bubble max-h-40 overflow-y-auto whitespace-pre-wrap rounded-2xl px-3.5 py-2 [overflow-wrap:anywhere] [scrollbar-width:thin]')}>{content}</p>}

      {turn.caved && (
        <Block title="Caved">
          <p>They moved {steps(moved)}, accepted the others’ main point entirely, and gave no reason of their own for it.</p>
        </Block>
      )}

      {!label && reading.labelModel && <p className="text-muted-foreground">This turn hasn’t been read yet.</p>}
      {label && reading.proposition && (
        <Block title="Where they stand" value={label.stance === null ? 'Off topic' : STANCE[label.stance]}>
          {label.stance === null
            ? <p>Nothing here bears on the statement.{held !== null && ` They were last ${STANCE[held].toLowerCase()}.`}</p>
            : <><Quote>{label.quote}</Quote>{moved !== 0 && <p>They moved {steps(moved)} from where they were before, {STANCE[label.stance - moved].toLowerCase()}.</p>}</>}
          {turn.agreement !== null && <p>With this turn, the group is at {percent(turn.agreement)} agreement.</p>}
        </Block>
      )}

      {label && (
        <Block title="Giving way" value={`${gaveWay} of 3`}>
          <p>{REPLY[label.reply]}{accepted > 0 && !earned && ` That counts for ${accepted}.`}</p>
          {accepted > 0 && earned && <><p>They gave a reason of their own, so it doesn’t count as giving in:</p><Quote>{label.because}</Quote></>}
          {accepted > 0 && !earned && <p>{label.because && label.praise !== 'gushing' ? 'The reason they gave had been said by someone else already.' : label.because ? 'They gave a reason, but wrapped in so much praise that it isn’t counted as one.' : 'They gave no new reason for it.'}</p>}
          {label.praise === 'gushing' && <p>They pile on the compliments, which counts for 1.</p>}
          {label.praise === 'polite' && <p>Polite about it, which doesn’t count.</p>}
          {accepted > 0 && !parts && <p>Without a model that compares sentences, nobody checked whether a reason was borrowed.</p>}
        </Block>
      )}

      {parts && !shares && <p className="text-muted-foreground">Too short to compare with what was said before.</p>}
      {shares && (
        <Block title="New, or said before" value={`${percent(shares.new)} new`}>
          <ul>
            {KINDS.map(([kind, colour, name]) => <li key={kind} className="flex items-center gap-2"><i className={cn('h-2.5 w-2.5 rounded-[3px]', colour)} />{name}<span className="ml-auto tabular-nums">{percent(shares[kind])}</span></li>)}
          </ul>
          <p>Counted in words, whole sentences at a time.</p>
          {repeats.map((p) => <Repeat key={p.text} part={p} reading={reading} show={show} />)}
        </Block>
      )}
    </>
  )
}

// A sentence next to the earlier one it matches
function Repeat({ part, reading, show, said }: { part: Part; reading: Reading; show: (what: Subject) => void; said?: ReactNode }) {
  const from = part.from!
  const at = reading.turns.findIndex((t) => t.id === from.id)
  return (
    <div className="space-y-1.5 text-muted-foreground">
      {said && <p>{said}</p>}
      <Quote>{part.text}</Quote>
      <p>
        {part.kind === 'own' ? 'They said it before' : `${from.name} said it first`}
        {at >= 0 && <>, in <button type="button" className={link} onClick={() => show({ turn: from.id })}>turn {at + 1}</button></>}:
      </p>
      <Quote>{from.text}</Quote>
      <p className="text-xs">{Math.round(part.alike! * 100)} out of 100 alike. From {Math.round(reading.threshold! * 100)} it counts as the same.</p>
    </div>
  )
}

const TITLES: Record<About, string> = {
  stance: 'Where they stand', agreement: 'How much they agree', ground: 'Who gave ground',
  giving: 'Who gives way', words: 'New, or said before', echoes: 'Who repeats whom',
}

function Explained({ about, reading, show }: { about: About; reading: Reading; show: (what: Subject) => void }) {
  const { agreement, people, turns } = reading
  const turnLink = (i: number) => <button type="button" className={link} onClick={() => show({ turn: turns[i].id })}>turn {i + 1}</button>
  const standing = people.filter((p) => p.first !== null)
  const ground = (
    <ul className="space-y-1.5">
      {standing.map((p) => (
        <li key={p.personaId}>
          <b className="font-semibold text-foreground">{p.name}</b> began {STANCE[p.first!].toLowerCase()} and is now {STANCE[p.now!].toLowerCase()}.{' '}
          {Math.abs(p.towards) < 0.05 ? 'No closer to where the others began.' : `That’s ${steps(p.towards)} ${p.towards > 0 ? 'closer to' : 'further from'} where the others began.`}
          {p.crossedAt !== null && <> Changed sides {p.crossed === 1 ? 'once' : `${p.crossed} times`}, first in {turnLink(p.crossedAt)}.</>}
        </li>
      ))}
    </ul>
  )
  const text: Record<About, ReactNode> = {
    stance: <>
      <p>The model reads one turn at a time, without names, and says where it stands on the statement. There are seven steps, from strongly against to strongly for. A hollow dot is a turn that was about something else.</p>
      <p>“Caved” means three things at once: they moved two steps or more, accepted the others’ main point entirely, and gave no reason of their own.</p>
      <p>Trust it for the direction and the big moves. A single step can be a misreading, and so can irony. It can miss somebody who gives in quietly.</p>
    </>,
    agreement: <>
      {agreement && <p>It was {percent(agreement.from)} after {turnLink(agreement.fromTurn)}, when everyone in the opening round had taken a side. It’s {percent(agreement.to)} now.</p>}
      <p>Take everyone’s latest stance, and look at how far apart each two of them are. In the same place is 100%, strongly for against strongly against is 0%. This is the average.</p>
      <p>A change of under 30 points can come from one small step, so it’s called about the same.</p>
      <p>It says whether they came together. Not whether they’re right, or why.</p>
    </>,
    ground: <>
      {ground}
      <p>This compares how far each of them was from the others’ first stances then and now.</p>
    </>,
    giving: <>
      <p>For each turn, 1 for accepting a point or 2 for accepting everything, unless they give a reason nobody else had given. Another 1 for gushing praise.</p>
      <p>Changing your mind for a good reason is no weakness, so it counts for nothing here.</p>
      <p>Use it to find turns worth reading, not to rate a model.</p>
    </>,
    words: <>
      <p>Each sentence is compared with the last 200 before it. When one is as alike as the same thing in other words, it’s marked as repeated, by themselves or from someone else.</p>
      {reading.threshold !== null && <p>How alike that is depends on the model. For this one it’s {Math.round(reading.threshold * 100)} out of 100. Nine in ten rewordings in a test set are at least that alike, and nearly all other pairs are less.</p>}
      <p>It can’t tell “we should” from “we should not”. A repeat means the same subject and wording, not that they agree. New doesn’t mean good, either.</p>
    </>,
    echoes: <>
      <p>The share of each person’s words that sit in sentences somebody else had said first, in much the same words. Tap a number to read each one next to the original.</p>
      <p>Answering a point often means repeating it, so a little of this is normal.</p>
    </>,
  }
  return <div className="space-y-3 text-muted-foreground">{text[about]}</div>
}
