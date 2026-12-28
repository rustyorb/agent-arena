'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Square, Volume2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { fetchModels, postSpeech, readyEngines } from '@/lib/speech/browser'
import { EngineInfo, engineInfo, parseVoice, SpeechModel, VoiceRef } from '@/lib/speech/engines'
import { Reader } from '@/lib/speech/reader'

const select = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50'

export const priceNote = ({ perMillion }: SpeechModel) => {
  if (perMillion === null) return 'price unknown'
  if (perMillion === 0) return 'free'
  const cents = perMillion / 10 // for a minute, which is about a thousand characters
  return cents < 0.1 ? 'under 0.1¢ a minute' : `${cents < 10 ? cents.toFixed(1).replace('.0', '') : Math.round(cents)}¢ a minute`
}

// The voice a persona speaks with when a chat is read aloud. `value` is the
// JSON kept in Persona.voice.
export function VoicePicker({ name, value, onChange }: { name: string; value: string | null; onChange: (value: string | null) => void }) {
  const voice = parseVoice(value)
  const [ready, setReady] = useState<EngineInfo[]>([])
  const [models, setModels] = useState<Record<string, SpeechModel[]>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [trying, setTrying] = useState<AbortController | null>(null)
  const [choosing, setChoosing] = useState<string | null>(null) // a service whose voices are on their way
  const engine = choosing ?? voice?.engine

  useEffect(() => { setReady(readyEngines()) }, [])
  useEffect(() => {
    if (!engine || engine === choosing || models[engine]) return
    let current = true
    fetchModels(engine).then(
      (list) => current && setModels((all) => ({ ...all, [engine]: list })),
      (error: Error) => current && setProblem(error.message)
    )
    return () => { current = false }
  }, [engine, choosing, models])

  const [reader] = useState(() => new Reader({ onLine() {}, onNote() {}, onTaken() {}, seatOf: () => 0, hasVoice: () => true }))
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => { stop.current?.abort(); reader.close() }, [reader])

  const set = (next: VoiceRef | null) => {
    stop.current?.abort()
    setProblem(null)
    onChange(next && JSON.stringify(next))
  }
  const list = engine ? models[engine] : undefined
  const model = list?.find((m) => m.id === voice?.model)

  // Choosing a service starts on its usual model, and that on its first voice
  const chooseEngine = async (id: string) => {
    if (!id) return set(null)
    setProblem(null)
    setChoosing(id)
    try {
      const found = models[id] ?? (await fetchModels(id))
      setModels((all) => ({ ...all, [id]: found }))
      const first = found.find((m) => m.id === engineInfo(id)!.model) ?? found[0]
      if (first) set({ engine: id, model: first.id, voice: first.voices[0].id })
      else setProblem('It has no voices to choose from.')
    } catch (error) {
      setProblem((error as Error).message)
    } finally {
      setChoosing(null)
    }
  }

  const listen = async () => {
    const abort = new AbortController()
    stop.current?.abort()
    stop.current = abort
    setTrying(abort)
    setProblem(null)
    reader.claim()
    try {
      const sample = `Hello, I’m ${name.trim() || 'your new persona'}. This is how I sound when the chat is read aloud.`
      const res = await postSpeech('/api/voices/listen', { voice, text: sample }, abort.signal)
      await reader.play(await res.blob(), abort.signal)
    } catch (error) {
      if (!abort.signal.aborted) setProblem((error as Error).message)
    } finally {
      setTrying((now) => (now === abort ? null : now))
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="voice-engine">Voice</Label>
      <div className="grid gap-2 sm:grid-cols-2">
        <select id="voice-engine" className={select} value={engine ?? ''} onChange={(e) => chooseEngine(e.target.value)}>
          <option value="">Picked for them</option>
          {ready.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          {engine && !ready.some((e) => e.id === engine) && <option value={engine}>{engineInfo(engine)!.name} (not set up here)</option>}
        </select>
        {voice && !choosing && list && list.length > 1 && (
          <select
            aria-label="Voice model" className={select} value={voice.model}
            onChange={(e) => set({ engine: voice.engine, model: e.target.value, voice: list.find((m) => m.id === e.target.value)!.voices[0].id })}
          >
            {!model && <option value={voice.model}>{voice.model}</option>}
            {list.map((m) => <option key={m.id} value={m.id}>{m.name}, {priceNote(m)}</option>)}
          </select>
        )}
        {choosing && <p className="self-center text-sm text-muted-foreground">Fetching its voices</p>}
        {voice && !choosing && (
          <div className="flex gap-2 sm:col-span-2">
            <select aria-label="Which voice" className={select} disabled={!model} value={voice.voice} onChange={(e) => set({ ...voice, voice: e.target.value })}>
              {!model?.voices.some((v) => v.id === voice.voice) && <option value={voice.voice}>{list || problem ? voice.voice : 'Loading the voices'}</option>}
              {model?.voices.map((v) => <option key={v.id} value={v.id}>{v.name}{v.note ? ` (${v.note})` : ''}</option>)}
            </select>
            <Button type="button" variant="secondary" className="h-10 shrink-0" disabled={!model && !trying} onClick={() => (trying ? stop.current?.abort() : listen())}>
              {trying ? <Square className="mr-2 h-4 w-4" /> : <Volume2 className="mr-2 h-4 w-4" />}{trying ? 'Stop' : 'Listen'}
            </Button>
          </div>
        )}
      </div>
      {problem && <p role="alert" className="text-sm">{problem}</p>}
      <p className="text-xs text-muted-foreground">
        {voice
          ? 'For when a chat is read aloud or made into a podcast.'
          : ready.length
            ? 'In each chat they get a voice nobody else there has. Or choose one here.'
            : <>They get one of the browser’s voices. <Link href="/settings#voices" className="underline underline-offset-2">Set up better ones in Settings</Link>, then choose one here.</>}
      </p>
    </div>
  )
}
