import { NARRATOR_ID } from '../outsiders'
import { estimateTokens } from '../pricing'
import { ChatMessage } from '../providers/types'
import { asHeard, asSaid } from '../sources'
import { ConductorSettings, DEFAULT_CONDUCTOR, MODE_SEASONING } from '../conductor'

export interface Message {
  id: string
  personaId: string
  personaName: string
  model: string
  content: string
  sources?: string | null
  createdAt: Date
}

export interface Persona {
  id: string
  name: string
  avatar: string | null
  systemPrompt: string
  position: string | null
  temperature: number
  maxTokens: number
  provider: string
  model: string
}

export interface TurnManagerConfig {
  mode: 'free' | 'debate' | 'interview' | 'round-robin'
  topic: string
  personas: Persona[]
  history: Message[]
  conductor?: ConductorSettings
}

export class TurnManager {
  private mode: string
  private topic: string
  private personas: Persona[]
  private history: Message[]
  private conductor: ConductorSettings

  constructor(config: TurnManagerConfig) {
    this.mode = config.mode
    this.topic = config.topic
    this.personas = config.personas
    this.history = config.history
    this.conductor = config.conductor || DEFAULT_CONDUCTOR
  }

  getNextSpeaker(): Persona {
    switch (this.mode) {
      case 'round-robin':
        return this.getRoundRobinSpeaker()
      case 'debate':
        return this.getDebateSpeaker()
      case 'interview':
        return this.getInterviewSpeaker()
      case 'free':
      default:
        return this.getFreeSpeaker()
    }
  }

  // Unified "merged-run" prompt format. The speaker's own past turns become
  // raw `assistant` messages (first-person, no name prefix — no screenplay
  // drift). Every consecutive run of OTHER voices collapses into ONE `user`
  // message containing that stretch of labeled transcript. This keeps perfect
  // user/assistant alternation for any number of personas — with exactly two
  // it degenerates into the classic backrooms format — so every provider and
  // local chat template renders it cleanly.
  //
  // The turn instruction comes back separately. It moves to a new place every
  // turn, so baking it into the history would keep any prompt cache from
  // matching.
  buildPrompt(persona: Persona, historyTokens?: number): { messages: ChatMessage[]; instruction?: string } {
    const messages: ChatMessage[] = []

    messages.push({
      role: 'system',
      content: this.buildSystemPrompt(persona)
    })

    if (this.history.length === 0) {
      messages.push({
        role: 'user',
        content: this.conductor.openingPrompt.replace('{topic}', this.topic)
      })
      return { messages }
    }

    // Collapse history into alternating own/others blocks
    const recentHistory = this.recallable(historyTokens)
    const forgotten = this.history.length - recentHistory.length
    const blocks: Array<{ own: boolean; content: string }> = []
    for (const msg of recentHistory) {
      const own = msg.personaId === persona.id
      const text =
        own ? asSaid(msg)
        : msg.personaId === NARRATOR_ID ? `[Scene: ${msg.content}]`
        : `${msg.personaName}: ${asHeard(msg)}`
      const last = blocks[blocks.length - 1]
      // Same side twice in a row happens on both: someone can be told to go again
      if (last && last.own === own) {
        last.content += `\n\n${text}`
      } else {
        blocks.push({ own, content: text })
      }
    }

    // Topic reminder seeds the context. Merged into the first user block when
    // possible so the sequence always starts user-first with no doubled roles.
    let topicLine = `[The conversation topic: "${this.topic}"]`
    const opening = this.history.slice(0, forgotten).find(m => m.personaId === persona.id)
    if (opening) topicLine += `\n\n[Earlier parts of the conversation are left out. You opened with: "${asSaid(opening)}"]`
    if (!blocks[0].own) {
      blocks[0].content = `${topicLine}\n\n${blocks[0].content}`
    } else {
      blocks.unshift({ own: false, content: topicLine })
    }

    const seasoning = MODE_SEASONING[this.mode]
    const instruction = `[${this.conductor.turnPrompt}${seasoning ? ` ${seasoning}` : ''}]`
    // The speaker went last, so there's no user message for it to follow
    const alone = blocks[blocks.length - 1].own
    if (alone) blocks.push({ own: false, content: instruction })

    for (const block of blocks) {
      messages.push({
        role: block.own ? 'assistant' : 'user',
        content: block.content
      })
    }

    return { messages, instruction: alone ? undefined : instruction }
  }

  // The part of the history this speaker gets to see. When it outgrows the
  // context, the oldest messages go in big steps, a quarter of the room at a
  // time. Dropping one per turn would change the start of every prompt, and a
  // prompt cache only matches from the start.
  private recallable(room?: number): Message[] {
    const { historyDepth } = this.conductor
    const history = historyDepth ? this.history.slice(-historyDepth) : this.history
    if (!room) return history

    const sizes = history.map(m => estimateTokens(m.personaName + asHeard(m)))
    const total = sizes.reduce((a, b) => a + b, 0)
    if (total <= room) return history

    const step = room / 4
    let toDrop = Math.ceil((total - room) / step) * step
    let start = 0
    while (toDrop > 0 && start < history.length - 1) toDrop -= sizes[start++]
    return history.slice(start)
  }

  private buildSystemPrompt(persona: Persona): string {
    let prompt = persona.systemPrompt

    if (persona.position) {
      prompt += `\n\nYour position in this debate: ${persona.position}`
    }

    if (this.conductor.styleSuffix.trim()) {
      prompt += `\n\n${this.conductor.styleSuffix}`
    }

    return prompt
  }

  // Who speaks next is always worked out from the history: a new manager is
  // made for every turn, so nothing can be remembered in here. People who
  // aren't in the cast (a human, the narrator) don't count as having a turn.
  private lastSpeaker(): Persona | undefined {
    const last = this.history.findLast(m => this.personas.some(p => p.id === m.personaId))
    return this.personas.find(p => p.id === last?.personaId)
  }

  // Whoever has been silent the longest. Those who never spoke come first, in
  // the order of the cast.
  private quietest(candidates: Persona[]): Persona {
    const lastTurn = (p: Persona) => this.history.findLastIndex(m => m.personaId === p.id)
    return candidates.reduce((a, b) => (lastTurn(b) < lastTurn(a) ? b : a))
  }

  private getRoundRobinSpeaker(): Persona {
    // Strict rotation
    const last = this.lastSpeaker()
    return this.personas[last ? (this.personas.indexOf(last) + 1) % this.personas.length : 0]
  }

  private getDebateSpeaker(): Persona {
    // Someone with a different position answers, if there is one
    const last = this.lastSpeaker()
    const opponents = last ? this.personas.filter(p => p.position !== last.position) : []
    return this.quietest(opponents.length > 0 ? opponents : this.personas)
  }

  private getInterviewSpeaker(): Persona {
    // First persona asks questions, others answer in rotation
    const [interviewer, ...interviewees] = this.personas
    return this.lastSpeaker() === interviewer ? this.quietest(interviewees) : interviewer
  }

  private getFreeSpeaker(): Persona {
    return this.quietest(this.personas)
  }
}
