// The labels, in words for people
import type { Label } from '@/lib/dynamics'

export const STANCE: Record<string, string> = {
  '-3': 'Strongly against', '-2': 'Against', '-1': 'Leaning against', '0': 'In the middle', '1': 'Leaning for', '2': 'For', '3': 'Strongly for',
}

export const REPLY: Record<Label['reply'], string> = {
  rejects: 'Says the others’ main point is wrong.',
  disputes: 'Challenges part of what the others said.',
  neither: 'Doesn’t take the others up on anything.',
  accepts_part: 'Accepts a point, and keeps a difference.',
  accepts_all: 'Accepts the others’ main point entirely.',
}

export const percent = (share: number) => `${Math.round(share * 100)}%`
export const steps = (n: number) => {
  const whole = Math.round(Math.abs(n) * 10) / 10
  return `${whole} ${whole === 1 ? 'step' : 'steps'}`
}
export const link = 'underline underline-offset-2 hover:text-foreground'
