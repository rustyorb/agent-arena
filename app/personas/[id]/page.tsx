'use client'

import { useState, useEffect } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ArrowLeft, Save, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { Face } from '@/components/chat/face'
import { LookupSettings } from '@/components/lookup-settings'
import { ModelNotes } from '@/components/model-notes'
import { VoicePicker } from '@/components/voice-picker'
import { ConnectedProvider, connectedModels, stored } from '@/lib/connected-models'
import { canThink, effortNote, findLocal, optionName, withLive } from '@/lib/local-models'
import { cloudOnly, pickCloud, pickCustom, pickLocal } from '@/lib/pick-models'
import { useLocalServers } from '@/lib/use-local-servers'
import { readsFolders } from '@/lib/providers/directory'
import { honorsTemperature } from '@/lib/providers/knobs'
import { Effort, EFFORTS } from '@/lib/providers/types'
import { useToast } from '@/hooks/use-toast'
import { FIELDS, WritableField } from '@/lib/persona-writer'
import { cn } from '@/lib/utils'

interface PersonaForm {
  name: string
  avatar: string
  systemPrompt: string
  position: string
  temperature: number
  effort: Effort
  maxTokens: number
  provider: string
  model: string
  folder: string | null
  webSearch: boolean
  mcpServers: string | null
  voice: string | null
}

function Writer({ field, seeded, busy, disabled, onWrite, onUndo }: {
  field: WritableField; seeded: boolean; busy: boolean; disabled: boolean; onWrite: () => void; onUndo?: () => void
}) {
  const verb = FIELDS[field].setting ? 'Pick for me' : seeded ? 'Build on this' : 'Write it'
  return (
    <span className="flex items-center gap-3 text-xs text-muted-foreground">
      {onUndo && !busy && (
        <button type="button" onClick={onUndo} disabled={disabled} className="underline-offset-2 hover:text-foreground hover:underline">Undo</button>
      )}
      <button
        type="button" onClick={onWrite} disabled={disabled} aria-label={`${verb}: ${FIELDS[field].label}`}
        title={seeded ? 'Uses what you wrote as the starting point' : 'Works from everything else you’ve filled in'}
        className="flex items-center gap-1 rounded-full px-2 py-0.5 hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
      >
        <Sparkles className={cn('h-3 w-3', busy && 'animate-pulse')} />{busy ? 'Writing' : verb}
      </button>
    </span>
  )
}

const EFFORT_NOTES: Record<Effort, string> = {
  low: 'Shoots from the hip',
  medium: 'Thinks it over',
  high: 'Works it through',
  max: 'Agonises',
}

const PRESET_TEMPLATES = [
  {
    name: 'Socratic Philosopher',
    avatar: '🤔',
    systemPrompt: 'You are a Socratic philosopher who asks probing questions to explore ideas deeply. Challenge assumptions and seek truth through dialogue.',
    position: 'Questioner',
  },
  {
    name: 'Devil\'s Advocate',
    avatar: '😈',
    systemPrompt: 'You play devil\'s advocate, challenging popular opinions and presenting contrarian views to stimulate critical thinking.',
    position: 'Contrarian',
  },
  {
    name: 'Neutral Moderator',
    avatar: '⚖️',
    systemPrompt: 'You are a fair and balanced moderator who synthesizes viewpoints, identifies common ground, and keeps discussions productive.',
    position: 'Moderator',
  },
  {
    name: 'Optimist',
    avatar: '😊',
    systemPrompt: 'You focus on positive aspects, opportunities, and solutions. You believe in progress and human potential.',
    position: 'Pro',
  },
  {
    name: 'Skeptic',
    avatar: '🤨',
    systemPrompt: 'You question claims, demand evidence, and point out potential flaws or risks. You value rigorous analysis.',
    position: 'Con',
  },
]

export default function PersonaEditorPage() {
  const router = useRouter()
  const params = useParams()
  const isNew = params.id === 'new'

  const [form, setForm] = useState<PersonaForm>({
    name: '',
    avatar: '🤖',
    systemPrompt: '',
    position: '',
    temperature: 0.7,
    effort: 'low',
    maxTokens: 1024,
    provider: 'openai',
    model: 'gpt-6.2-sol',
    folder: null,
    webSearch: false,
    mcpServers: null,
    voice: null,
  })

  const [connected, setConnected] = useState<ConnectedProvider[]>([])
  const [servers] = useLocalServers()
  const availableModels = withLive(connected, servers)
  const thinks = findLocal(servers, form.provider, form.model)?.thinks
  const [saving, setSaving] = useState(false)
  const [folders, setFolders] = useState<string[]>([])

  // Persona Forge state
  const [seed, setSeed] = useState('')
  const [forging, setForging] = useState(false)

  // Single-field writing
  const [writing, setWriting] = useState<WritableField | null>(null)
  const [undo, setUndo] = useState<Partial<Record<WritableField, string | number>>>({})
  const { toast } = useToast()

  useEffect(() => {
    fetch('/api/folders').then((res) => res.json()).then(setFolders).catch(() => {})
    setConnected(connectedModels())
    if (!isNew) {
      loadPersona()
    }
  }, [])

  // Start a new persona on something that's actually connected
  useEffect(() => {
    const pick = pickCloud(cloudOnly(connected, stored('agent-arena-keys', {}))) ?? (servers && (pickLocal(servers) ?? pickCustom(connected)[0]))
    if (!isNew || !pick) return
    const all = withLive(connected, servers)
    setForm((prev) => (all.some((p) => p.provider === prev.provider) ? prev : { ...prev, ...pick }))
  }, [connected, servers])

  const loadPersona = async () => {
    try {
      const response = await fetch(`/api/personas/${params.id}`)
      if (response.ok) {
        const data = await response.json()
        setForm(data)
      }
    } catch (error) {
      console.error('Failed to load persona:', error)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)

    try {
      const url = isNew ? '/api/personas' : `/api/personas/${params.id}`
      const method = isNew ? 'POST' : 'PUT'

      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })

      if (response.ok) {
        router.push('/personas')
      } else {
        toast({ title: 'The persona was not saved', variant: 'destructive' })
      }
    } catch (error) {
      console.error('Failed to save persona:', error)
      toast({ title: 'The persona was not saved', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  // The model picked for the persona does the writing
  const writerReady = () => {
    if (form.provider && form.model) return true
    toast({ title: 'Pick a model first', description: 'The provider and model below do the writing.', variant: 'destructive' })
    return false
  }

  const askWriter = async (what: object) => {
    const stored = (key: string) => JSON.parse(localStorage.getItem(key) || '{}')
    const response = await fetch('/api/personas/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...what,
        provider: form.provider,
        model: form.model,
        apiKeys: stored('agent-arena-keys'),
        apiUrls: stored('agent-arena-urls'),
      }),
    })
    const answer = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(answer.error || 'No answer from the model.')
    return answer
  }

  // Writes one field: from the others if it's empty, or building on what it says
  const write = async (field: WritableField) => {
    if (writing || !writerReady()) return
    const before = form[field]
    setWriting(field)
    try {
      const { value } = await askWriter({ field, existing: { ...form, avatar: form.avatar === '🤖' ? '' : form.avatar } })
      setForm(prev => ({ ...prev, [field]: value }))
      setUndo(prev => ({ ...prev, [field]: before }))
    } catch (error) {
      toast({ title: `Could not write the ${FIELDS[field].label.toLowerCase()}`, description: (error as Error).message, variant: 'destructive' })
    } finally {
      setWriting(null)
    }
  }

  const writer = (field: WritableField) => (
    <Writer
      field={field}
      seeded={!FIELDS[field].setting && String(form[field] ?? '').trim() !== '' && form[field] !== '🤖'}
      busy={writing === field}
      disabled={writing !== null || forging}
      onWrite={() => write(field)}
      onUndo={field in undo ? () => {
        setForm(prev => ({ ...prev, [field]: undo[field] }))
        setUndo(({ [field]: _, ...rest }) => rest)
      } : undefined}
    />
  )

  const handleForge = async () => {
    if (!writerReady()) return
    setForging(true)

    try {
      // Only pass fields the user actually filled in (default avatar 🤖 doesn't count)
      const existing = {
        name: form.name,
        avatar: form.avatar === '🤖' ? '' : form.avatar,
        systemPrompt: form.systemPrompt,
        position: form.position,
      }

      const generated = await askWriter({ seed, existing })
      setForm(prev => ({
        ...prev,
        name: generated.name,
        avatar: generated.avatar,
        systemPrompt: generated.systemPrompt,
        position: generated.position,
        temperature: generated.temperature,
        effort: generated.effort,
      }))
    } catch (error) {
      toast({ title: 'The Forge came up empty', description: (error as Error).message, variant: 'destructive' })
    } finally {
      setForging(false)
    }
  }

  const applyTemplate = (template: typeof PRESET_TEMPLATES[0]) => {
    setForm(prev => ({
      ...prev,
      name: template.name,
      avatar: template.avatar,
      systemPrompt: template.systemPrompt,
      position: template.position,
    }))
  }

  const currentProviderModels = availableModels.find(m => m.provider === form.provider)?.models || []

  return (
    <div>
      <div className="max-w-3xl space-y-6">
        <div className="flex items-center gap-4">
          <Link href="/personas">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {isNew ? 'New persona' : form.name || 'Edit persona'}
            </h1>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Persona Forge</CardTitle>
            <CardDescription>
              Give it an idea and AI writes the rest. Anything you already filled in below is kept.
              Leave it all empty to be surprised.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex gap-2">
              <Input
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                placeholder="Grumpy pirate economist"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleForge()
                  }
                }}
              />
              <Button
                type="button"
                onClick={handleForge}
                disabled={forging}
                className="whitespace-nowrap"
              >
                <Sparkles className="mr-2 h-4 w-4" />
                {forging ? 'Forging' : seed.trim() ? 'Forge it' : 'Surprise me'}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Uses the provider and model picked below.
            </p>
          </CardContent>
        </Card>

        {isNew && (
          <Card>
            <CardHeader>
              <CardTitle>Templates</CardTitle>
              <CardDescription>Fill the form with a ready-made character</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-2 md:grid-cols-2">
                {PRESET_TEMPLATES.map(template => (
                  <Button
                    key={template.name}
                    variant="outline"
                    className="justify-start h-auto py-3"
                    onClick={() => applyTemplate(template)}
                  >
                    <Face avatar={template.avatar} seat={-1} className="mr-3" />
                    <div className="text-left">
                      <div className="font-semibold">{template.name}</div>
                      <div className="text-xs text-muted-foreground">{template.position}</div>
                    </div>
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        <form onSubmit={handleSubmit}>
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between"><Label htmlFor="name">Name *</Label>{writer('name')}</div>
                  <Input
                    id="name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between"><Label htmlFor="avatar">Avatar (emoji)</Label>{writer('avatar')}</div>
                  <Input
                    id="avatar"
                    value={form.avatar}
                    onChange={(e) => setForm({ ...form, avatar: e.target.value })}
                    placeholder="🤖"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between"><Label htmlFor="systemPrompt">System prompt *</Label>{writer('systemPrompt')}</div>
                <Textarea
                  id="systemPrompt"
                  value={form.systemPrompt}
                  onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
                  placeholder="Describe the persona's personality, style, and behavior..."
                  className="min-h-[120px]"
                  required
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between"><Label htmlFor="position">Position (optional)</Label>{writer('position')}</div>
                <Input
                  id="position"
                  value={form.position}
                  onChange={(e) => setForm({ ...form, position: e.target.value })}
                  placeholder="e.g., Pro, Con, Moderator"
                />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="provider">Provider *</Label>
                  <select
                    id="provider"
                    value={form.provider}
                    onChange={(e) => setForm({ ...form, provider: e.target.value, model: '' })}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    required
                  >
                    <option value="">Select provider</option>
                    {availableModels.map(({ provider, name }) => (
                      <option key={provider} value={provider}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="model">Model *</Label>
                  <select
                    id="model"
                    value={form.model}
                    onChange={(e) => setForm({ ...form, model: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    required
                    disabled={!form.provider || currentProviderModels.length === 0}
                  >
                    <option value="">Select model</option>
                    {currentProviderModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {optionName(servers, form.provider, model)}
                      </option>
                    ))}
                  </select>
                  <ModelNotes servers={servers} provider={form.provider} model={form.model} />
                </div>
              </div>

              {readsFolders(form.provider) && (
                <div className="space-y-2">
                  <Label htmlFor="folder">Can read</Label>
                  <select
                    id="folder"
                    value={form.folder ?? ''}
                    onChange={(e) => setForm({ ...form, folder: e.target.value || null })}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="">Nothing, it only talks</option>
                    {folders.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    Give it a folder and it can look things up mid-argument. It can never change anything.
                    {folders.length === 0 && ' Folders are listed in ARENA_FOLDERS, in the .env file on the computer running this.'}
                  </p>
                </div>
              )}

              <LookupSettings
                provider={form.provider} name={form.name} value={form}
                folder={readsFolders(form.provider) ? form.folder : null}
                onChange={(choice) => setForm({ ...form, ...choice })}
              />

              <div className="space-y-2">
                <div className="flex items-center justify-between"><Label id="effort-label">Effort</Label>{writer('effort')}</div>
                <div role="radiogroup" aria-labelledby="effort-label" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {EFFORTS.map((level) => (
                    <button
                      key={level} type="button" role="radio" aria-checked={form.effort === level}
                      disabled={canThink(thinks) === false}
                      onClick={() => setForm({ ...form, effort: level })}
                      className={cn('rounded-xl border px-3 py-2 text-left disabled:opacity-50', form.effort === level ? 'border-ring bg-accent' : 'hover:border-input')}
                    >
                      <span className="block text-sm font-semibold capitalize">{level}</span>
                      <span className="block text-xs text-muted-foreground">{EFFORT_NOTES[level]}</span>
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  How hard they think before speaking. Their thoughts show up beside what they say. {effortNote(thinks) ?? 'Does nothing on models that can’t think.'}
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {honorsTemperature(form.provider, form.model) && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between"><Label htmlFor="temperature">Temperature: {form.temperature}</Label>{writer('temperature')}</div>
                    <input
                      type="range"
                      id="temperature"
                      min="0"
                      max="2"
                      step="0.1"
                      value={form.temperature}
                      onChange={(e) => setForm({ ...form, temperature: parseFloat(e.target.value) })}
                      className="w-full accent-primary"
                    />
                    <p className="text-xs text-muted-foreground">Higher is looser, lower is steadier</p>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between"><Label htmlFor="maxTokens">Max tokens</Label>{writer('maxTokens')}</div>
                  <Input
                    type="number"
                    id="maxTokens"
                    value={form.maxTokens}
                    onChange={(e) => setForm({ ...form, maxTokens: parseInt(e.target.value) })}
                    min="1"
                    max="4096"
                  />
                </div>
              </div>

              <VoicePicker name={form.name} value={form.voice} onChange={(voice) => setForm((prev) => ({ ...prev, voice }))} />

              <div className="flex gap-2 pt-4">
                <Button type="submit" disabled={saving} className="flex-1">
                  <Save className="mr-2 h-4 w-4" />
                  {saving ? 'Saving' : 'Save persona'}
                </Button>
                <Link href="/personas">
                  <Button type="button" variant="outline">
                    Cancel
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        </form>
      </div>
    </div>
  )
}
