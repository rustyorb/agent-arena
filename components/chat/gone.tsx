import Link from 'next/link'

// What a deleted chat's address shows
export function Gone() {
  return (
    <div className="grid flex-1 place-items-center p-8 text-center">
      <div>
        <h1 className="text-lg font-semibold">This chat is gone</h1>
        <p className="mt-1 text-muted-foreground">It was deleted, or the link is wrong.</p>
        <Link href="/chat" className="mt-4 inline-block font-semibold underline underline-offset-4 hover:no-underline">Back to your chats</Link>
      </div>
    </div>
  )
}
