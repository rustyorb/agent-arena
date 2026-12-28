'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { Sidebar } from '@/components/sidebar'
import { StopEverything } from '@/components/stop-everything'
import { cn } from '@/lib/utils'

// Messenger layout. On a phone it's one pane at a time: the list, or what you
// opened from it.
export function AppFrame({ children }: { children: React.ReactNode }) {
  const path = usePathname()
  const onList = path === '/' || path === '/chat'
  const inChat = /^\/chat\/(?!new$)/.test(path)

  return (
    <div className="flex h-dvh flex-col">
      <StopEverything />
      <div className="flex min-h-0 flex-1">
      <Sidebar className={onList ? 'flex' : 'hidden md:flex'} />
      <main className={cn('min-w-0 flex-1 flex-col', onList ? 'hidden md:flex' : 'flex')}>
        {inChat || onList ? (
          children
        ) : (
          <div className="flex-1 overflow-y-auto">
            <div className="mx-auto max-w-4xl px-4 pb-16 pt-5 md:px-8 md:pt-8">
              <Link href="/chat" className="mb-4 flex items-center gap-1 text-sm text-muted-foreground md:hidden">
                <ChevronLeft className="h-4 w-4" /> Chats
              </Link>
              {children}
            </div>
          </div>
        )}
      </main>
      </div>
    </div>
  )
}
