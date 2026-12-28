import type { Arena, ArenaMessage } from '@/lib/use-arena'
import { HUMAN_ID } from '@/lib/use-arena'

export interface Utterance {
  id: string
  personaId: string
  name: string
  model: string
  content: string
  kind: 'voice' | 'human' | 'judge'
  seat: number // place in the cast, -1 for the human and the judge
  live?: boolean
}

export const LIVE_ID = 'live'

// Stored messages plus the turn being spoken right now, as one list.
export function utterances({ messages, live, cast }: Arena): Utterance[] {
  const seat = (id: string) => cast.findIndex((p) => p.id === id)
  const list = messages.map((m: ArenaMessage): Utterance => ({
    id: m.id,
    personaId: m.personaId,
    name: m.personaId === HUMAN_ID ? 'You' : m.personaName,
    model: shortModel(m.model),
    // Verdicts are stored with Markdown bold for the export
    content: m.isJudge ? m.content.replaceAll('**', '') : m.content,
    kind: m.isJudge ? 'judge' : m.personaId === HUMAN_ID ? 'human' : 'voice',
    seat: m.isJudge ? -1 : seat(m.personaId),
  }))
  const speaker = live && cast.find((p) => p.id === live.personaId)
  if (speaker) {
    list.push({
      id: LIVE_ID, personaId: speaker.id, name: speaker.name, model: shortModel(speaker.model),
      content: live.content, kind: 'voice', seat: seat(speaker.id), live: true,
    })
  }
  return list
}

// "anthropic/claude-opus-5-5" and "org/some-model" both read as their last part
export const shortModel = (model: string) => model.split('/').pop() || model

export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && !!target.closest('input, textarea, select, button, a, [role="menu"], [role="dialog"]')
