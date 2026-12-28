import { cn } from '@/lib/utils'

export const seatClass = (seat: number) => (seat < 0 ? 'seat-none' : `seat-${seat % 8}`)

export function Face({ avatar, seat, className }: { avatar?: string | null; seat: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(seatClass(seat), 'face grid h-9 w-9 shrink-0 select-none place-items-center rounded-full text-lg leading-none', className)}
    >
      {avatar || '🤖'}
    </span>
  )
}

// Up to three overlapping faces, standing in for a group photo
export function Faces({ avatars, ring }: { avatars: Array<string | null | undefined>; ring: string }) {
  const shown = avatars.slice(0, 3)
  return (
    <span className="relative block h-11 w-11 shrink-0">
      {shown.map((a, i) => (
        <Face
          key={i} avatar={a} seat={i}
          className={cn(
            'absolute h-7 w-7 text-sm ring-2', ring,
            shown.length === 1 && 'inset-0 h-11 w-11 text-xl',
            shown.length === 2 && ['left-0 top-0', 'bottom-0 right-0'][i],
            shown.length === 3 && ['left-2 top-0', 'bottom-0 left-0 h-6 w-6 text-xs', 'bottom-0 right-0 h-6 w-6 text-xs'][i]
          )}
        />
      ))}
    </span>
  )
}
