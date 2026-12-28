'use client'

import { useParams } from 'next/navigation'
import { Gone } from '@/components/chat/gone'
import { GroupChat } from '@/components/chat/group-chat'
import { useArena } from '@/lib/use-arena'

export default function ChatPage() {
  const { id } = useParams<{ id: string }>()
  // Keyed so switching chats never carries a running turn or a draft across
  return <Chat key={id} id={id} />
}

function Chat({ id }: { id: string }) {
  const arena = useArena(id)
  if (arena.gone) return <Gone />
  if (!arena.conversation) return <div className="flex-1" />
  return <GroupChat arena={arena} />
}
