'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { priceNote } from '@/components/voice-picker'
import { useToast } from '@/hooks/use-toast'
import { DIRECTORY } from '@/lib/providers/directory'
import { fetchModels, postSpeech, readyEngines, saveSpeechChoice, speechAccess, speechChoice } from '@/lib/speech/browser'
import { EngineInfo, engineInfo, ENGINES, SpeechChoice, SpeechModel } from '@/lib/speech/engines'

const isShared = (id: string) => DIRECTORY.some((p) => p.id === id)
const select = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm'

const save = (store: string, id: string, value: string) => {
  const all = JSON.parse(localStorage.getItem(store) || '{}')
  localStorage.setItem(store, JSON.stringify({ ...all, [id]: value }))
}

// Which service reads chats aloud. The ones that also have models use the key
// saved for those, so it's only typed once.
export function VoiceSettings() {
  const { toast } = useToast()
  const [ready, setReady] = useState<EngineInfo[]>([])
  const [choice, setChoice] = useState<SpeechChoice | null>(null)
  const [models, setModels] = useState<SpeechModel[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const [opened, setOpened] = useState<string | null>(null)

  useEffect(() => {
    setReady(readyEngines())
    setChoice(speechChoice())
  }, [])
  const engine = choice?.engine
  const onModels = useEffectEvent((list: SpeechModel[]) => {
    setModels(list)
    // Your own server has no usual model to start with
    if (choice && !choice.model && list[0]) choose({ ...choice, model: list[0].id })
  })
  useEffect(() => {
    if (!engine) return
    let current = true
    fetchModels(engine).then(
      (list) => { if (current) onModels(list) },
      (error: Error) => { if (current) { setModels([]); setProblem(error.message) } }
    )
    return () => { current = false }
  }, [engine])

  const choose = (next: SpeechChoice | null) => {
    setProblem(null)
    if (next?.engine !== engine) setModels([])
    setChoice(next)
    saveSpeechChoice(next)
  }

  const onTested = (info: EngineInfo, found: SpeechModel[]) => {
    setReady(readyEngines())
    setOpened(null)
    const voices = new Set(found.flatMap((m) => m.voices.map((v) => v.id))).size
    // The first one set up is the one they'll want to hear
    if (!choice) choose({ engine: info.id, model: (found.find((m) => m.id === info.model) ?? found[0]).id })
    toast({ title: `${info.name} is ready`, description: `${voices} voices to choose from.` })
  }

  const rest = ENGINES.filter((e) => !ready.some((r) => r.id === e.id))
  const unlisted = choice && !models.some((m) => m.id === choice.model)

  return (
    // A key may have been saved further up the page since
    <Card id="voices" className="scroll-mt-4" onFocus={() => setReady(readyEngines())}>
      <CardHeader>
        <CardTitle>Voices</CardTitle>
        <CardDescription>Who reads chats aloud, and speaks in the podcasts you make of them. All of these voices are AI-generated.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="speech-engine">Read aloud with</Label>
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              id="speech-engine" className={select} value={engine ?? ''}
              onChange={(e) => {
                const info = engineInfo(e.target.value)
                choose(info ? { engine: info.id, model: info.model } : null)
              }}
            >
              <option value="">This browser’s own voices, free</option>
              {ready.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              {engine && !ready.some((e) => e.id === engine) && <option value={engine}>{engineInfo(engine)?.name} (not set up here)</option>}
            </select>
            {choice && models.length > 0 && (models.length > 1 || unlisted) && (
              <select aria-label="Voice model" className={select} value={choice.model} onChange={(e) => choose({ ...choice, model: e.target.value })}>
                {unlisted && <option value={choice.model}>Choose a model</option>}
                {models.map((m) => <option key={m.id} value={m.id}>{m.name}, {priceNote(m)}</option>)}
              </select>
            )}
          </div>
          {problem && <p role="alert" className="text-sm">{problem}</p>}
          <p className="text-xs text-muted-foreground">
            Everyone in a chat gets a voice of their own. You can also choose one for a persona, on its page. What it costs comes out of the chat’s budget.
          </p>
        </div>

        <div className="space-y-3 border-t pt-5">
          <p className="text-sm font-medium">Set up a voice service</p>
          <div className="flex flex-wrap gap-2">
            {[...ready, ...rest].map((e) => (
              <button
                key={e.id} type="button" aria-expanded={opened === e.id} onClick={() => setOpened(opened === e.id ? null : e.id)}
                className="flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm hover:border-input hover:bg-accent aria-expanded:border-ring aria-expanded:bg-accent"
              >
                {e.name}{ready.includes(e) && <Badge variant="secondary" className="-mr-1.5">Ready</Badge>}
              </button>
            ))}
          </div>
          {opened && <Setup key={opened} info={engineInfo(opened)!} onTested={onTested} />}
        </div>
      </CardContent>
    </Card>
  )
}

function Setup({ info, onTested }: { info: EngineInfo; onTested: (info: EngineInfo, models: SpeechModel[]) => void }) {
  const [saved] = useState(speechAccess)
  const [key, setKey] = useState(saved.apiKeys[info.id] ?? '')
  const [url, setUrl] = useState(saved.apiUrls[info.id] ?? info.url)
  const [testing, setTesting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const reused = isShared(info.id) && Boolean(saved.apiKeys[info.id])

  const test = async () => {
    setTesting(true)
    setProblem(null)
    try {
      const body = { engine: info.id, test: true, apiKeys: { [info.id]: key.trim() }, apiUrls: { [info.id]: url.trim() } }
      const { models } = await (await postSpeech('/api/voices', body)).json()
      if (!models.length) throw new Error('It answered, but has no voices to offer.')
      save('agent-arena-keys', info.id, key.trim())
      save('agent-arena-urls', info.id, url.trim())
      onTested(info, models)
    } catch (error) {
      setProblem((error as Error).message)
    } finally {
      setTesting(false)
    }
  }

  return (
    <form className="space-y-3 rounded-xl border p-4" onSubmit={(e) => { e.preventDefault(); test() }}>
      <p className="text-sm">
        {info.note}{' '}
        {info.link && <a href={info.link} target="_blank" rel="noreferrer" className="underline underline-offset-2">How to install it</a>}
        {reused && 'Uses the key you saved for its models.'}
      </p>
      {!reused && (
        <Input
          type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)}
          aria-label={`${info.name} key`} placeholder={info.key === 'optional' ? 'API Key (optional)' : 'API Key'}
        />
      )}
      {!isShared(info.id) && (
        <Input
          className="font-mono text-xs" value={url} onChange={(e) => setUrl(e.target.value)}
          aria-label="Its address" placeholder={info.url || 'http://192.168.0.50:8000/v1'}
        />
      )}
      {problem && <p role="alert" className="text-sm">{problem}</p>}
      <Button type="submit" className="w-full sm:w-auto" disabled={testing || !url.trim() || (info.key === 'required' && !key.trim())}>
        {testing ? 'Testing' : 'Test and fetch voices'}
      </Button>
    </form>
  )
}
