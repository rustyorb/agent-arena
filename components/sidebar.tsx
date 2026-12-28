'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Moon, Settings, SquarePen, Sun, Trash2, Users } from 'lucide-react'
import { Faces } from '@/components/chat/face'
import { startTime } from '@/components/chat/thread'
import { useToast } from '@/hooks/use-toast'
import { useTheme } from '@/lib/theme-context'
import { HUMAN_ID, NARRATOR_ID } from '@/lib/outsiders'
import { CHANGED_EVENT, readable } from '@/lib/use-arena'
import { cn } from '@/lib/utils'

interface ListedChat {
  id: string
  title: string
  topic: string
  personas: string
  createdAt: string
  run: { status: string; startAt: string | null } | null
  messages: Array<{ personaId: string; personaName: string; content: string; createdAt: string }>
}

const lastActive = (c: ListedChat) => c.messages[0]?.createdAt ?? c.createdAt

const when = (iso: string) => {
  const date = new Date(iso)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 864e5)
  if (days <= 0) return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (days === 1) return 'Yesterday'
  if (days < 7) return date.toLocaleDateString([], { weekday: 'long' })
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export function Sidebar({ className }: { className?: string }) {
  const path = usePathname()
  const router = useRouter()
  const { toast } = useToast()
  const { theme, toggleTheme } = useTheme()
  const [chats, setChats] = useState<ListedChat[] | null>(null)
  const [avatars, setAvatars] = useState<Record<string, string | null>>({})

  const refresh = useEffectEvent(async () => {
    try {
      const [c, p] = await Promise.all([fetch('/api/conversations'), fetch('/api/personas')])
      const list: ListedChat[] = await c.json()
      const people: Array<{ id: string; avatar: string | null }> = await p.json()
      setChats(list.sort((a, b) => lastActive(b).localeCompare(lastActive(a))))
      setAvatars(Object.fromEntries(people.map((x) => [x.id, x.avatar])))
      // Chats that lost their keys when the server restarted can go on now
      const apiKeys = JSON.parse(localStorage.getItem('agent-arena-keys') || '{}')
      const apiUrls = JSON.parse(localStorage.getItem('agent-arena-urls') || '{}')
      if (list.some((x) => x.run?.status === 'waiting') && Object.values(apiKeys).some(Boolean)) {
        await fetch('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKeys, apiUrls }) })
      }
    } catch {
      setChats((prev) => prev ?? [])
    }
  })
  useEffect(() => {
    const onChange = () => { refresh() }
    onChange()
    window.addEventListener(CHANGED_EVENT, onChange)
    // Other chats may be going too, and they don't tell this page
    const timer = setInterval(() => { if (!document.hidden) onChange() }, 15_000)
    return () => {
      window.removeEventListener(CHANGED_EVENT, onChange)
      clearInterval(timer)
    }
  }, [path])

  const remove = async (chat: ListedChat) => {
    if (!confirm(`Delete "${chat.title}" and everything said in it?`)) return
    const res = await fetch(`/api/conversations/${chat.id}`, { method: 'DELETE' })
    if (!res.ok) {
      toast({ title: 'That conversation was not deleted', variant: 'destructive' })
      return
    }
    setChats((prev) => prev?.filter((c) => c.id !== chat.id) ?? null)
    if (path.startsWith(`/chat/${chat.id}`)) router.push('/chat')
  }

  const foot = 'flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground'

  return (
    <aside className={cn('w-full flex-col border-r bg-[--rail] md:w-[320px]', className)}>
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <Link href="/chat" className="text-xl font-bold tracking-tight">Agent Arena</Link>
        <Link
          href="/chat/new"
          className="flex items-center gap-2 rounded-full bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground hover:brightness-110"
        >
          <SquarePen className="h-4 w-4" /> New chat
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-1 [scrollbar-width:thin]" aria-label="Conversations">
        {chats?.length === 0 && (
          <p className="px-3 py-8 text-sm text-muted-foreground">No chats yet. Start one and they show up here.</p>
        )}
        {chats?.map((c) => {
          const last = c.messages[0]
          const active = path.startsWith(`/chat/${c.id}`)
          const cast: string[] = JSON.parse(c.personas)
          return (
            <div key={c.id} className={cn('group relative rounded-xl', active ? 'bg-accent' : 'hover:bg-accent/50')}>
              <Link href={`/chat/${c.id}`} aria-current={active ? 'page' : undefined} className="flex items-center gap-3 px-2.5 py-2.5">
                <Faces avatars={cast.map((id) => avatars[id])} ring={active ? 'ring-accent' : 'ring-[--rail]'} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate font-semibold">{c.title}</span>
                    {['running', 'pausing'].includes(c.run?.status ?? '') && (
                      <span className="h-2 w-2 shrink-0 self-center rounded-full bg-[#5fbf7f]" title="Talking now" />
                    )}
                    <time className="ml-auto shrink-0 text-xs text-muted-foreground">
                      {when(lastActive(c))}
                    </time>
                  </span>
                  <span className="block truncate text-sm text-muted-foreground group-focus-within:pr-7 group-hover:pr-7 [@media(hover:none)]:pr-7">
                    {c.run?.status === 'scheduled' && c.run.startAt ? `Starts ${startTime(c.run.startAt, 'short')}` : last ? `${last.personaId === NARRATOR_ID ? '' : last.personaId === HUMAN_ID ? 'You: ' : `${last.personaName}: `}${last.content.replace(/\*\*/g, '')}` : readable(c.topic)}
                  </span>
                </span>
              </Link>
              <button
                type="button" onClick={() => remove(c)} aria-label={`Delete ${c.title}`}
                className="absolute bottom-1.5 right-1.5 rounded-md p-1.5 text-muted-foreground opacity-0 hover:text-destructive focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          )
        })}
      </nav>

      <div className="flex gap-1 border-t p-2">
        <Link href="/personas" className={cn(foot, path.startsWith('/personas') && 'bg-accent text-foreground')}>
          <Users className="h-4 w-4" /> Personas
        </Link>
        <Link href="/settings" className={cn(foot, path === '/settings' && 'bg-accent text-foreground')}>
          <Settings className="h-4 w-4" /> Settings
        </Link>
        <button type="button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Use light mode' : 'Use dark mode'} className={cn(foot, 'flex-none px-3')}>
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>
    </aside>
  )
}
