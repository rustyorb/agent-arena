'use client'

import { useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'

// A command to paste into a terminal. We never run it ourselves.
export function CopyCommand({ command }: { command: string }) {
  const text = useRef<HTMLElement>(null)
  const [state, setState] = useState<'Copy' | 'Copied' | 'Press Ctrl+C'>('Copy')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command)
      setState('Copied')
    } catch {
      // Browsers keep the clipboard from pages opened over plain http from
      // another computer, so try the old way there. Failing that, it's selected.
      getSelection()?.selectAllChildren(text.current!)
      setState(document.execCommand('copy') ? 'Copied' : 'Press Ctrl+C')
    }
    setTimeout(() => setState('Copy'), 2500)
  }

  return (
    <div className="flex min-w-0 items-center gap-1 rounded-md bg-secondary pl-2.5">
      <code ref={text} className="min-w-0 flex-1 break-all py-1.5 text-xs">{command}</code>
      <button
        type="button" onClick={copy} aria-label={`Copy ${command}`}
        className="flex h-9 shrink-0 items-center gap-1 rounded-md px-2.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        {state === 'Copied' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{state}
      </button>
    </div>
  )
}
