// What two branches have in common, and how they went on from there
import { isOutsider } from '@/lib/outsiders'
import { type ArenaMessage, type Conversation, spendOf } from '@/lib/use-arena'
import { readScoreboard } from '@/lib/verdict'

const origin = (m: ArenaMessage) => m.originId ?? m.id

// How many messages they share from the start. An edited copy is where they part.
export function sharedCount(a: ArenaMessage[], b: ArenaMessage[]) {
  const i = a.findIndex((m, n) => !b[n] || origin(m) !== origin(b[n]) || m.content !== b[n].content)
  return i < 0 ? a.length : i
}

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length

export interface Tally {
  turns: number
  cost: number
  unpriced: number
  speakers: Map<string, { name: string; turns: number; words: number }>
}

export function tally(messages: ArenaMessage[]): Tally {
  const said = messages.filter((m) => !m.isJudge)
  const speakers: Tally['speakers'] = new Map()
  for (const m of said) {
    const s = speakers.get(m.personaId) ?? { name: m.personaName, turns: 0, words: 0 }
    speakers.set(m.personaId, { name: s.name, turns: s.turns + 1, words: s.words + wordsIn(m.content) })
  }
  const { total, unpriced } = spendOf(messages)
  return { turns: said.filter((m) => !isOutsider(m.personaId)).length, cost: total, unpriced, speakers }
}

export const pointsIn = (chat: Conversation) => (chat.judgeId || chat.scores ? readScoreboard(chat.scores, chat.messages).totals : null)
