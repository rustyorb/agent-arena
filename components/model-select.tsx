import { ModelNotes } from '@/components/model-notes'
import { Label } from '@/components/ui/label'
import type { ConnectedProvider } from '@/lib/connected-models'
import { LocalServers, optionName } from '@/lib/local-models'
import type { Pick } from '@/lib/pick-models'

const key = (provider: string, model: string) => JSON.stringify([provider, model])

export function ModelSelect({ id, label, options, servers, value, onChange }: {
  id: string; label: React.ReactNode; options: ConnectedProvider[]; servers: LocalServers | null; value: Pick; onChange: (pick: Pick) => void
}) {
  return (
    <div className="min-w-0">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id} value={key(value.provider, value.model)}
        onChange={(e) => { const [provider, model] = JSON.parse(e.target.value); onChange({ provider, model }) }}
        className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
      >
        {options.map((p) => (
          <optgroup key={p.provider} label={p.name}>
            {p.models.map((m) => <option key={m.id} value={key(p.provider, m.id)}>{optionName(servers, p.provider, m)}</option>)}
          </optgroup>
        ))}
      </select>
      <ModelNotes servers={servers} provider={value.provider} model={value.model} />
    </div>
  )
}
