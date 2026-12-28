import { NARRATOR_ID } from '../outsiders'
import { estimateTokens } from '../pricing'
import { ChatMessage } from '../providers/types'
import { ConductorSettings, DEFAULT_CONDUCTOR, MODE_SEASONING } from '../conductor'

export interface Message {
  id: string
  personaId: string
  personaName: string
  model: string
  content: string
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
  private currentIndex: number = 0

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
        own ? msg.content
        : msg.personaId === NARRATOR_ID ? `[Scene: ${msg.content}]`
        : `${msg.personaName}: ${msg.content}`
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
    if (opening) topicLine += `\n\n[Earlier parts of the conversation are left out. You opened with: "${opening.content}"]`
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

    const sizes = history.map(m => estimateTokens(m.personaName + m.content))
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

  private getRoundRobinSpeaker(): Persona {
    // Strict rotation
    const speaker = this.personas[this.currentIndex % this.personas.length]
    this.currentIndex++
    return speaker
  }

  private getDebateSpeaker(): Persona {
    // Alternate between personas with different positions
    if (this.history.length === 0) {
      return this.personas[0]
    }

    const lastSpeaker = this.history[this.history.length - 1]
    const lastPersona = this.personas.find(p => p.id === lastSpeaker.personaId)

    // Find next persona with different position (or just next one)
    const otherPersonas = this.personas.filter(p =>
      p.id !== lastPersona?.id && p.position !== lastPersona?.position
    )

    if (otherPersonas.length > 0) {
      return otherPersonas[0]
    }

    // Fallback: pick next persona in order without incrementing shared index
    const lastIndex = this.personas.findIndex(p => p.id === lastSpeaker.personaId)
    return this.personas[(lastIndex + 1) % this.personas.length]
  }

  private getInterviewSpeaker(): Persona {
    // First persona asks questions, others answer in rotation
    if (this.history.length === 0) {
      return this.personas[0] // Interviewer starts
    }

    const lastSpeaker = this.history[this.history.length - 1]

    // If interviewer just spoke, pick next interviewee
    if (lastSpeaker.personaId === this.personas[0].id) {
      const interviewees = this.personas.slice(1)
      const speaker = interviewees[this.currentIndex % interviewees.length]
      this.currentIndex++
      return speaker
    }

    // Otherwise, back to interviewer
    return this.personas[0]
  }

  private getFreeSpeaker(): Persona {
    // Smart selection: pick someone who hasn't spoken recently
    if (this.history.length === 0) {
      return this.personas[0]
    }

    // Get last 3 speakers
    const recentSpeakers = this.history.slice(-3).map(m => m.personaId)
    
    // Find personas who haven't spoken recently
    const candidates = this.personas.filter(p => !recentSpeakers.includes(p.id))
    
    if (candidates.length > 0) {
      return candidates[0]
    }

    // Fallback: pick next persona in order without incrementing shared index
    const lastSpeakerId = this.history[this.history.length - 1].personaId
    const lastIndex = this.personas.findIndex(p => p.id === lastSpeakerId)
    return this.personas[(lastIndex + 1) % this.personas.length]
  }
}
