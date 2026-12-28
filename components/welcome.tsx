import Link from 'next/link'

const STEPS = [
  { href: '/settings', name: 'Connect a provider', detail: 'Paste a key, or point at LM Studio or Ollama on your own machine.' },
  { href: '/personas', name: 'Make some personas', detail: 'Give each one a personality and a model. Mixing models is the fun part.' },
  { href: '/chat/new', name: 'Put them in a chat', detail: 'Pick two or more, give them something to talk about, and listen in.' },
]

export function Welcome() {
  return (
    <div className="grid flex-1 place-items-center overflow-y-auto p-8">
      <div className="max-w-md">
        <h1 className="text-2xl font-bold tracking-tight">Pick a chat, or start a new one</h1>
        <p className="mt-2 text-muted-foreground">Every member is a different AI. You can sit back or join in.</p>
        <ol className="mt-8 space-y-5">
          {STEPS.map((s, i) => (
            <li key={s.href} className="flex gap-4">
              <span className="w-4 shrink-0 font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
              <div>
                <Link href={s.href} className="font-semibold underline underline-offset-4 hover:no-underline">{s.name}</Link>
                <p className="text-sm text-muted-foreground">{s.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
