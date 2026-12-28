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
import { DIRECTORY, isAgent, providerName } from '@/lib/providers/directory'
import { honorsTemperature } from '@/lib/providers/knobs'
import { Effort, EFFORTS } from '@/lib/providers/types'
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
  })

  const [availableModels, setAvailableModels] = useState<Array<{ provider: string; models: any[] }>>([])
  const [saving, setSaving] = useState(false)
  const [folders, setFolders] = useState<string[]>([])

  // Persona Forge state
  const [seed, setSeed] = useState('')
  const [forging, setForging] = useState(false)

  useEffect(() => {
    fetch('/api/folders').then((res) => res.json()).then(setFolders).catch(() => {})
    loadModels()
    if (!isNew) {
      loadPersona()
    }
  }, [])

  const loadModels = () => {
    const allModels = []
    const providers = DIRECTORY.map((p) => p.id)

    // Include user-defined custom providers from /settings
    try {
      const customDefs = JSON.parse(localStorage.getItem('agent-arena-custom-providers') || '[]')
      providers.push(...customDefs.map((c: { id: string }) => c.id))
    } catch {}

    for (const provider of providers) {
      const stored = localStorage.getItem(`models-${provider}`)
      if (stored) {
        try {
          const models = JSON.parse(stored)
          allModels.push({ provider, models })
        } catch (e) {
          console.error(`Failed to parse models for ${provider}:`, e)
        }
      }
    }
    
    setAvailableModels(allModels)
  }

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
        alert('Failed to save persona')
      }
    } catch (error) {
      console.error('Failed to save persona:', error)
      alert('Failed to save persona')
    } finally {
      setSaving(false)
    }
  }

  const handleForge = async () => {
    if (!form.provider || !form.model) {
      alert('Pick a provider and model below first — the Forge uses it to generate.')
      return
    }
    setForging(true)

    try {
      const keysStr = localStorage.getItem('agent-arena-keys')
      const apiKeys = keysStr ? JSON.parse(keysStr) : {}
      const urlsStr = localStorage.getItem('agent-arena-urls')
      const apiUrls = urlsStr ? JSON.parse(urlsStr) : {}

      // Only pass fields the user actually filled in (default avatar 🤖 doesn't count)
      const existing = {
        name: form.name,
        avatar: form.avatar === '🤖' ? '' : form.avatar,
        systemPrompt: form.systemPrompt,
        position: form.position,
      }

      const response = await fetch('/api/personas/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seed,
          existing,
          provider: form.provider,
          model: form.model,
          apiKeys,
          apiUrls,
        }),
      })

      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        throw new Error(err.error || 'Generation failed')
      }

      const generated = await response.json()
      setForm(prev => ({
        ...prev,
        name: generated.name,
        avatar: generated.avatar,
        systemPrompt: generated.systemPrompt,
        position: generated.position,
        temperature: generated.temperature,
      }))
    } catch (error) {
      console.error('Forge failed:', error)
      alert(`Forge failed: ${(error as Error).message}`)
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
                  <Label htmlFor="name">Name *</Label>
                  <Input
                    id="name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="avatar">Avatar (emoji)</Label>
                  <Input
                    id="avatar"
                    value={form.avatar}
                    onChange={(e) => setForm({ ...form, avatar: e.target.value })}
                    placeholder="🤖"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="systemPrompt">System Prompt *</Label>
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
                <Label htmlFor="position">Debate Position (optional)</Label>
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
                    {availableModels.map(({ provider }) => (
                      <option key={provider} value={provider}>
                        {providerName(provider)}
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
                    {currentProviderModels.map((model: any) => (
                      <option key={model.id} value={model.id}>
                        {model.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {isAgent(form.provider) && (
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

              <div className="space-y-2">
                <Label id="effort-label">Effort</Label>
                <div role="radiogroup" aria-labelledby="effort-label" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {EFFORTS.map((level) => (
                    <button
                      key={level} type="button" role="radio" aria-checked={form.effort === level}
                      onClick={() => setForm({ ...form, effort: level })}
                      className={cn('rounded-xl border px-3 py-2 text-left', form.effort === level ? 'border-ring bg-accent' : 'hover:border-input')}
                    >
                      <span className="block text-sm font-semibold capitalize">{level}</span>
                      <span className="block text-xs text-muted-foreground">{EFFORT_NOTES[level]}</span>
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  How hard they think before speaking. Their thoughts show up beside what they say. Does nothing on models that can’t think.
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {honorsTemperature(form.provider, form.model) && (
                  <div className="space-y-2">
                    <Label htmlFor="temperature">Temperature: {form.temperature}</Label>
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
                  <Label htmlFor="maxTokens">Max Tokens</Label>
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
