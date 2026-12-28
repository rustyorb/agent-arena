import { describe, findLocal, LocalServers, isLocalServer } from '@/lib/local-models'

// What the picked model can do, if it's one on Ollama or LM Studio. Says
// nothing about the others, or about anything the server didn't tell us.
export function ModelNotes({ servers, provider, model }: { servers: LocalServers | null; provider: string; model: string }) {
  const local = findLocal(servers, provider, model)
  if (!local || !isLocalServer(provider)) return null
  const { facts, warning } = describe(local, servers?.[provider].graphicsBytes)
  if (facts.length === 0 && !warning) return null
  return (
    <div className="mt-1.5 space-y-1 text-xs text-muted-foreground">
      {facts.length > 0 && <p>{facts.join(' · ')}</p>}
      {warning && <p className="text-foreground">{warning}.</p>}
    </div>
  )
}
