'use client'

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useToast } from '@/hooks/use-toast'
import type { ConductorSettings } from '@/lib/conductor'
import { advance, type LiveTurn, type RunCommand, type RunEvent, type RunState } from '@/lib/run-state'
import { HUMAN_ID, isOutsider } from '@/lib/outsiders'
import { readScoreboard } from '@/lib/verdict'
import { useReader } from '@/lib/speech/use-reader'
import { initVoices } from '@/lib/voice'

export interface ArenaMessage {
  id: string
  personaId: string
  personaName: string
  model: string
  content: string
  thinking: string | null
  isJudge: boolean
  verdict: string | null // JSON Verdict
  originId: string | null // set on what a branch took along
  createdAt: string
  inputTokens: number | null
  cachedTokens: number | null
  outputTokens: number | null
  costUsd: number | null
  sources: string | null // JSON Source[]
  lookups: string | null // JSON Lookup[]
}

export interface CastMember {
  id: string
  name: string
  avatar: string | null
  provider: string
  model: string
  effort: string
  systemPrompt: string
  position: string | null
  temperature: number
  maxTokens: number
  folder: string | null
  voice: string | null // JSON VoiceRef
}

export interface Conversation {
  id: string
  title: string
  topic: string
  mode: string
  personas: string // JSON array of persona ids
  judgeId: string | null
  scores: string | null
  budgetUsd: number
  sideCostUsd: number
  direction: string | null
  messages: ArenaMessage[]
  speech: { total: number; unpriced: number } // what reading aloud has cost
}

// Fired whenever a conversation changes, so the sidebar can catch up
export const CHANGED_EVENT = 'arena:changed'

const readStored = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback
  } catch {
    return fallback
  }
}

// Keys and Prompt Lab settings live in this browser. The server gets them with
// each command that makes somebody talk, and keeps the keys in memory only.
const requestSettings = () => ({
  apiKeys: readStored<Record<string, string>>('agent-arena-keys', {}),
  apiUrls: readStored<Record<string, string>>('agent-arena-urls', {}),
  conductor: readStored<Partial<ConductorSettings>>('agent-arena-conductor', {}),
})

const spokenTurns = (messages: ArenaMessage[]) =>
  messages.filter((m) => !m.isJudge && !isOutsider(m.personaId)).length

// Turns on models we have no price for are counted, not guessed at
export const priceOf = (messages: ArenaMessage[]) => ({
  total: messages.reduce((n, m) => n + (m.costUsd ?? 0), 0),
  unpriced: messages.filter((m) => m.outputTokens && m.costUsd === null).length,
})

// What this chat spent. What a branch took along was paid for elsewhere
export const paidHere = (messages: ArenaMessage[]) => messages.filter((m) => !m.originId)
export const spendOf = (messages: ArenaMessage[]) => priceOf(paidHere(messages))

export const postJson = async (url: string, body: unknown, method = 'POST') => {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'The server did not accept that.')
  return res.json()
}

// Gets a new chat going before its page opens. If that fails they can still
// press Start there, which says what's wrong.
export const startChat = (id: string) =>
  postJson(`/api/conversations/${id}/run`, { action: 'start', ...requestSettings() }).catch(() => {})

// Some topics are notes to the models, marked the way they know it
export const readable = (topic: string) => topic.replace(/<\/?OOC>/gi, '')

// Everything a conversation screen can do, with no opinion on how it looks.
// The server drives the chat; this watches, and passes on what the user wants.
// A replay reads aloud what it shows, not what's being said meanwhile. A quiet
// one never makes a sound, and leaves whoever is reading elsewhere alone.
export function useArena(id: string, { replay = false, quiet = false } = {}) {
  const { toast } = useToast()
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [people, setPeople] = useState<CastMember[]>([])
  const [run, setRun] = useState<RunState | null>(null)
  const [live, setLive] = useState<LiveTurn | null>(null)
  const [connected, setConnected] = useState(true)
  const [gone, setGone] = useState(false)
  const [voiceOn, setVoiceOn] = useState(false)
  const [measured, setMeasured] = useState(0) // goes up when the Dynamics page has more to show

  const { reader, reading } = useReader({ chat: conversation, people, onTaken: () => setVoiceOn(false) })

  const fail = useCallback(
    (title: string, error: unknown) =>
      toast({ title, description: (error as Error).message || String(error), variant: 'destructive' }),
    [toast]
  )

  // Loads can overlap. An answer asked for before `oldest` is out of date, and
  // showing it would take back a message that's already on the page.
  const loads = useRef({ asked: 0, oldest: 0 })
  const load = useCallback(async () => {
    const mine = ++loads.current.asked
    const [chat, personas] = await Promise.all([fetch(`/api/conversations/${id}`), fetch('/api/personas')])
    if (chat.status === 404) return setGone(true)
    if (!chat.ok) throw new Error('This conversation could not be loaded.')
    const [loaded, everyone] = await Promise.all([chat.json(), personas.json()])
    if (mine < loads.current.oldest) return
    loads.current.oldest = mine
    setConversation(loaded)
    setPeople(everyone)
    window.dispatchEvent(new Event(CHANGED_EVENT))
  }, [id])

  const onEvent = useEffectEvent((event: RunEvent) => {
    switch (event.type) {
      case 'state':
        setRun(event.data)
        setLive(event.data.live)
        if (event.data.status === 'pausing' && !replay) reader.stop()
        break
      case 'thinking':
      case 'content':
      case 'aside':
      case 'lookup':
        setLive((prev) => prev && advance(prev, event))
        break
      case 'measured':
        setMeasured((n) => n + 1)
        break
      case 'changed':
        load().catch((error) => fail('Could not refresh the conversation', error))
        break
      case 'spoke': {
        // The saved message takes the live one's place in one go, so the thread
        // never gets shorter in between
        const message = event.data.message as unknown as ArenaMessage // its date is a string by now
        loads.current.oldest = loads.current.asked + 1
        setConversation((prev) =>
          prev && !prev.messages.some((m) => m.id === message.id) ? { ...prev, messages: [...prev.messages, message] } : prev
        )
        setLive(null)
        // After Pause the speaker still finishes, but nobody wants to hear it
        if (voiceOn && !replay && run?.status !== 'pausing') reader.add(message)
        break
      }
      case 'error':
        fail('Something went wrong', new Error(event.data))
    }
  })

  const show = useEffectEvent(() => {
    load().catch((error) => fail('Could not open the conversation', error))
  })
  const onOpen = useEffectEvent(() => {
    // Also after a lost connection, when anything may have happened meanwhile
    setConnected(true)
    show()
  })
  const onRefused = useEffectEvent(() => {
    load().catch(() => {}) // finds out if the chat is gone. The page already says the server is lost
  })
  // A browser allows six connections to a server across all its tabs, so a tab
  // nobody is looking at gives its own up, unless it's reading aloud
  const wantsStream = useEffectEvent(() => !document.hidden || voiceOn)

  // Doesn't wait for the stream: it never opens for a chat that's gone
  useEffect(() => { show() }, [id])

  useEffect(() => {
    if (gone) return
    let source: EventSource | null = null
    let retry: ReturnType<typeof setTimeout>
    const close = () => {
      clearTimeout(retry)
      source?.close()
      source = null
    }
    const open = () => {
      close()
      const opened = (source = new EventSource(`/api/conversations/${id}/live`))
      opened.onopen = () => onOpen()
      opened.onmessage = (message) => onEvent(JSON.parse(message.data))
      opened.onerror = () => {
        setConnected(false)
        // The browser keeps retrying a lost connection, but not a refused one
        if (opened.readyState !== EventSource.CLOSED) return
        onRefused()
        retry = setTimeout(open, 5000)
      }
    }
    const follow = () => {
      if (!wantsStream()) close()
      else if (!source) open()
    }
    follow()
    document.addEventListener('visibilitychange', follow)
    return () => {
      document.removeEventListener('visibilitychange', follow)
      close()
    }
  }, [id, gone])

  const onMount = useEffectEvent(() => {
    if (quiet) return
    initVoices()
    const on = localStorage.getItem('agent-arena-voice') === 'on'
    setVoiceOn(on)
    if (on) reader.claim()
  })
  useEffect(() => { onMount() }, [])

  const castIds = useMemo<string[]>(
    () => (conversation ? JSON.parse(conversation.personas) : []),
    [conversation]
  )
  const cast = useMemo(
    () => castIds.map((pid) => people.find((p) => p.id === pid)).filter((p): p is CastMember => !!p),
    [castIds, people]
  )
  const judge = people.find((p) => p.id === conversation?.judgeId) ?? null
  const messages = useMemo(() => conversation?.messages ?? [], [conversation])

  // Says whether it worked, so forms know when to let go of what was typed
  const attempt = async (what: string, request: () => Promise<unknown>) => {
    try {
      await request()
      return true
    } catch (error) {
      fail(what, error)
      return false
    }
  }

  // The new state comes in on the stream. The one in the answer can be older by
  // the time it gets here, so it isn't used.
  const send = (command: RunCommand) => {
    const talks = command.action === 'start' || command.action === 'turn' || command.action === 'verdict' || command.action === 'redo' || command.action === 'measure'
    if (command.action === 'pause' || command.action === 'stop') reader.stop()
    return attempt('That did not work', async () => {
      await postJson(`/api/conversations/${id}/run`, { ...command, ...(talks && requestSettings()) })
      window.dispatchEvent(new Event(CHANGED_EVENT))
    })
  }

  // As the user, the narrator, or any member
  const say = async (text: string, as = HUMAN_ID) =>
    text.trim() !== '' &&
    attempt('Your message was not sent', () => postJson(`/api/conversations/${id}/messages`, { content: text.trim(), personaId: as }))

  const editMessage = (messageId: string, content: string) =>
    attempt('The message was not changed', () => postJson(`/api/conversations/${id}/messages/${messageId}`, { content }, 'PATCH'))

  const removeMessage = (messageId: string) =>
    attempt('The message was not removed', () => postJson(`/api/conversations/${id}/messages/${messageId}`, {}, 'DELETE'))

  // Answers with the new chat's id, or nothing when it didn't work
  const branchOff = async (messageId: string) => {
    let branch: string | undefined
    await attempt('There is no branch', async () => { branch = (await postJson(`/api/conversations/${id}/branches`, { messageId })).id })
    return branch
  }

  const change = (
    what: Partial<Pick<Conversation, 'title' | 'topic' | 'mode' | 'budgetUsd' | 'direction' | 'judgeId'>> & { personas?: string[] }
  ) => attempt('That was not changed', () => postJson(`/api/conversations/${id}`, what, 'PATCH'))

  // Changes the persona itself, so it shows in every chat they're in
  const changePersona = (persona: CastMember, what: Partial<CastMember>) =>
    attempt(`${persona.name} was not changed`, () => postJson(`/api/personas/${persona.id}`, { ...persona, ...what }, 'PUT'))

  const toggleVoice = () => {
    const next = !voiceOn
    setVoiceOn(next)
    localStorage.setItem('agent-arena-voice', next ? 'on' : 'off')
    if (next) reader.claim()
    else reader.stop()
  }

  const talk = spendOf(messages)
  const speech = conversation?.speech ?? { total: 0, unpriced: 0 }
  const status = run?.status ?? 'idle'
  return {
    conversation,
    messages,
    cast,
    judge,
    live,
    run,
    status,
    connected,
    gone,
    judging: run?.judging ?? false,
    talking: Boolean(live || run?.judging), // somebody has the floor right now
    going: status === 'running' || status === 'pausing',
    turns: spokenTurns(messages),
    scoreboard: conversation?.judgeId ? readScoreboard(conversation.scores, messages) : null,
    send,
    people,
    say,
    editMessage,
    removeMessage,
    branchOff,
    change,
    changePersona,
    whispers: run?.whispers ?? {},
    whisper: (personaId: string, note: string | null) => {
      const { [personaId]: _, ...rest } = run?.whispers ?? {}
      return send({ action: 'set', whispers: note ? { ...rest, [personaId]: note } : rest })
    },
    broadcast: run?.broadcast ?? null,
    tellEveryone: (note: string | null) => send({ action: 'set', broadcast: note }),
    spend: { ...talk, total: talk.total + speech.total + (conversation?.sideCostUsd ?? 0), speech },
    measured,
    voiceOn,
    reader,
    reading, // the message being read aloud
    toggleVoice,
  }
}

export type Arena = ReturnType<typeof useArena>
