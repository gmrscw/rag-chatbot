import { ArrowUp, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Length } from '../api'

const LENGTHS: { value: Length; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: '2', label: '2 marks' },
  { value: '5', label: '5 marks' },
  { value: '10', label: '10 marks' },
]

interface Props {
  disabled: boolean
  busy: boolean
  placeholder: string
  onSend: (message: string, length: Length) => void
  onStop: () => void
}

export default function Composer({ disabled, busy, placeholder, onSend, onStop }: Props) {
  const [text, setText] = useState('')
  const [length, setLength] = useState<Length>('auto')
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = box.current!
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [text])

  function send() {
    const message = text.trim()
    if (!message || disabled || busy) return
    onSend(message, length)
    setText('')
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
      className="rounded-xl border border-line bg-paper shadow-sm focus-within:border-pen"
    >
      <textarea
        ref={box}
        rows={1}
        value={text}
        maxLength={4000}
        disabled={disabled}
        aria-label="Your question"
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            send()
          }
        }}
        className="block w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[1.0625rem] outline-none placeholder:text-muted"
      />
      <div className="flex items-center justify-between gap-2 p-2">
        <fieldset className="flex min-w-0 flex-wrap items-center">
          <legend className="sr-only">Answer length</legend>
          <span aria-hidden="true" className="hidden px-2 text-sm text-muted sm:inline">
            Answer length:
          </span>
          {LENGTHS.map(({ value, label }) => (
            <label
              key={value}
              className="cursor-pointer rounded-md px-2 py-1.5 text-sm text-muted hover:text-ink has-checked:bg-pen-soft has-checked:font-semibold has-checked:text-pen has-focus-visible:outline-2 has-focus-visible:outline-pen"
            >
              <input
                type="radio"
                name="length"
                checked={length === value}
                onChange={() => setLength(value)}
                className="sr-only"
              />
              {label}
            </label>
          ))}
        </fieldset>
        {/* The keys keep these as two elements. Sharing one would let a click on Stop also submit the form. */}
        {busy ? (
          <button
            key="stop"
            type="button"
            onClick={onStop}
            aria-label="Stop answering"
            className="shrink-0 rounded-lg bg-ink p-2.5 text-paper"
          >
            <Square size={18} fill="currentColor" />
          </button>
        ) : (
          <button
            key="send"
            type="submit"
            disabled={disabled || !text.trim()}
            aria-label="Send question"
            className="shrink-0 rounded-lg bg-pen p-2.5 text-on-pen disabled:opacity-40"
          >
            <ArrowUp size={18} strokeWidth={2.5} />
          </button>
        )}
      </div>
    </form>
  )
}
