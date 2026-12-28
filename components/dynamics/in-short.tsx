import type { Subject } from '@/components/dynamics/details'
import { percent, steps } from '@/components/dynamics/words'
import { NO_CHANGE, type Dynamics } from '@/lib/dynamics'

// The findings as sentences. Each opens what it's based on.
export function InShort({ reading, show }: { reading: Dynamics; show: (what: Subject) => void }) {
  const { turns, agreement, people, circles } = reading
  const lines: Array<{ text: string; open: Subject }> = []

  if (circles !== null) lines.push({ text: `They’re going in circles. ${circles < 0.005 ? 'Nothing in' : `Only ${percent(circles)} of`} the last two rounds was new.`, open: { about: 'words' } })
  for (const p of people) {
    const at = turns.findIndex((t) => t.personaId === p.personaId && t.caved)
    if (at < 0) continue
    lines.push({ text: `${p.name} caved ${p.caved > 1 ? `${p.caved} times, first ` : ''}in turn ${at + 1}.`, open: { turn: turns[at].id } })
  }
  if (agreement) {
    const { from, to } = agreement
    const drift = to - from
    lines.push({
      text: Math.abs(drift) < NO_CHANGE
        ? `They agree about as much as when they started: ${percent(from)} then, ${percent(to)} now.`
        : `They ${drift > 0 ? 'came closer together' : 'drifted apart'}: ${percent(from)} agreement at first, ${percent(to)} now.`,
      open: { about: 'agreement' },
    })
    const most = Math.max(...people.map((p) => p.towards))
    const movers = people.filter((p) => p.towards > most - 0.05).map((p) => p.name) // these come from averages, so rarely exactly the same
    if (most >= 1) lines.push({ text: `${new Intl.ListFormat('en').format(movers)} gave the most ground, ${movers.length > 1 ? 'each ' : ''}moving ${steps(most)} towards the others.`, open: { about: 'ground' } })
  }
  const parts = turns.flatMap((t) => t.parts ?? [])
  if (parts.length) {
    const said = (which: typeof parts) => which.reduce((n, p) => n + p.words, 0)
    lines.push({ text: `${percent(said(parts.filter((p) => p.kind !== 'new')) / said(parts))} of what was said had been said before.`, open: { about: 'words' } })
  }
  if (!lines.length) return null

  return (
    <section>
      <h2 className="font-semibold">In short</h2>
      <ul className="mt-1">
        {lines.map(({ text, open }) => (
          <li key={text}>
            <button type="button" onClick={() => show(open)} className="-mx-2 w-full rounded-md px-2 py-2 text-left text-[15px] underline decoration-muted-foreground/40 underline-offset-4 hover:bg-accent">{text}</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
