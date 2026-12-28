import { Face } from '@/components/chat/face'
import type { Subject } from '@/components/dynamics/details'
import { percent } from '@/components/dynamics/words'
import type { Dynamics } from '@/lib/dynamics'
import type { CastMember } from '@/lib/use-arena'

// Whose points end up in whose mouth
export function Echoes({ reading, cast, show }: { reading: Dynamics; cast: CastMember[]; show: (what: Subject) => void }) {
  const { people, echoes } = reading
  const seat = (id: string) => cast.findIndex((p) => p.id === id)
  const face = (id: string) => <Face avatar={id === 'human' ? '🙂' : cast[seat(id)]?.avatar} seat={seat(id)} className="h-7 w-7 text-sm" />
  const outsiders = echoes.filter((e) => !people.some((p) => p.personaId === e.of))
  const sources = [...people, ...outsiders.filter((e, i) => outsiders.findIndex((o) => o.of === e.of) === i).map((e) => ({ personaId: e.of, name: e.name }))]
  const most = Math.max(...echoes.map((e) => e.share))

  return (
    <section>
      <h2 className="font-semibold">Who repeats whom</h2>
      {echoes.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">Nobody has repeated anyone else’s point so far.</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            How much of what each person says was somebody else’s point first. Tap a number to read them.{' '}
            <button type="button" onClick={() => show({ about: 'echoes' })} className="underline underline-offset-2 hover:text-foreground">How this works</button>
          </p>
          <div className="mt-3 overflow-x-auto [scrollbar-width:thin]">
            <table className="border-separate border-spacing-1 text-sm">
              <thead>
                <tr>
                  <td />
                  {sources.map((p) => <th key={p.personaId} scope="col" className="min-w-16 pb-1 text-xs font-normal text-muted-foreground"><span className="mb-1 flex justify-center">{face(p.personaId)}</span>said by {p.name}</th>)}
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.personaId}>
                    <th scope="row" className="pr-2 text-left font-normal"><span className="flex items-center gap-2">{face(p.personaId)} {p.name}</span></th>
                    {sources.map((q) => {
                      const echo = echoes.find((e) => e.by === p.personaId && e.of === q.personaId)
                      if (!echo) return <td key={q.personaId} className="h-11 rounded-md bg-muted/40 text-center text-muted-foreground">{p.personaId === q.personaId ? '' : '0%'}</td>
                      return (
                        <td key={q.personaId} className="p-0">
                          <button
                            type="button" onClick={() => show({ by: p.personaId, of: q.personaId })}
                            aria-label={`${percent(echo.share)} of what ${p.name} said repeats ${q.name}`}
                            className="h-11 w-full rounded-md font-semibold tabular-nums hover:ring-2 hover:ring-ring"
                            style={{ background: `color-mix(in oklab, hsl(var(--foreground)) ${10 + (echo.share / most) * 22}%, transparent)` }}
                          >
                            {percent(echo.share)}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
