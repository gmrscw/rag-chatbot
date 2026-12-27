import { FileUp, LoaderCircle, Moon, Plus, Sun, Trash2, TriangleAlert, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ChatSummary, Doc } from '../api'

interface Props {
  docs: Doc[]
  excluded: Set<string>
  chats: ChatSummary[]
  chatId: string | null
  uploading: boolean
  open: boolean
  onClose: () => void
  onUpload: (files: File[]) => void
  onToggleDoc: (id: string) => void
  onToggleAll: () => void
  onDeleteDoc: (doc: Doc) => void
  onNewChat: () => void
  onOpenChat: (id: string) => void
  onDeleteChat: (chat: ChatSummary) => void
}

function describe(doc: Doc) {
  if (doc.status === 'processing') return 'Reading...'
  if (doc.status === 'failed') return doc.error
  const pages = `${doc.pages} ${doc.pages === 1 ? 'page' : 'pages'}`
  return doc.ocr_pages ? `${pages}, ${doc.ocr_pages} scanned` : pages
}

const deleteButton =
  'shrink-0 rounded p-1.5 text-muted hover:text-danger md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100'

export default function Sidebar(props: Props) {
  const { docs, excluded, chats, chatId, uploading, open } = props
  const ready = docs.filter((d) => d.status === 'ready')
  const allSelected = ready.every((d) => !excluded.has(d.id))
  const picker = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))

  function toggleTheme() {
    document.documentElement.classList.toggle('dark', !dark)
    localStorage.setItem('theme', dark ? 'light' : 'dark')
    setDark(!dark)
  }

  return (
    <aside
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        props.onUpload([...e.dataTransfer.files])
      }}
      className={`fixed inset-y-0 left-0 z-30 flex w-72 flex-col border-r border-line bg-desk transition-[translate,visibility] md:visible md:static md:translate-x-0 ${open ? 'translate-x-0' : 'invisible -translate-x-full'}`}
    >
      <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-line pr-2 pl-4">
        <svg viewBox="0 0 32 32" aria-hidden="true" className="size-7 shrink-0">
          <rect width="32" height="32" rx="7" fill="#2743c4" />
          <path d="M8 19h16v6H8z" fill="#ffe25a" />
          <path d="M8 9h16M8 14h11" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        <span className="flex-1 text-lg font-bold tracking-tight">Rag-chatBot</span>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={dark ? 'Use light theme' : 'Use dark theme'}
          className="rounded-md p-2 text-muted hover:text-ink"
        >
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button
          type="button"
          onClick={props.onClose}
          aria-label="Close menu"
          className="rounded-md p-2 text-muted hover:text-ink md:hidden"
        >
          <X size={18} />
        </button>
      </div>

      <div className="shrink-0 p-3">
        <button
          type="button"
          onClick={props.onNewChat}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-pen px-3 py-2.5 font-semibold text-on-pen hover:brightness-110"
        >
          <Plus size={18} /> New chat
        </button>
      </div>

      {/* Chats and PDFs scroll separately, so a long list of one never hides the other. */}
      <section aria-labelledby="chats-heading" className="flex min-h-0 flex-1 flex-col px-3 pb-3">
        <h2 id="chats-heading" className="px-2 pb-1 text-sm font-semibold text-muted">
          Chats
        </h2>
        {chats.length === 0 && <p className="px-2 py-1 text-sm text-muted">Your chats are saved here.</p>}
        <ul className="min-h-0 overflow-y-auto">
          {chats.map((chat) => (
            <li
              key={chat.id}
              className={`group flex items-center rounded-md ${chat.id === chatId ? 'bg-pen-soft' : 'hover:bg-paper'}`}
            >
              <button
                type="button"
                onClick={() => props.onOpenChat(chat.id)}
                aria-current={chat.id === chatId ? 'page' : undefined}
                className="min-w-0 flex-1 truncate px-2 py-2 text-left"
              >
                {chat.title}
              </button>
              <button
                type="button"
                onClick={() => props.onDeleteChat(chat)}
                aria-label={`Delete chat ${chat.title}`}
                className={`${deleteButton} mr-1`}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="pdfs-heading" className="flex max-h-1/2 shrink-0 flex-col border-t border-line p-3">
        <div className="flex items-center justify-between pb-1 pl-2">
          <h2 id="pdfs-heading" className="text-sm font-semibold text-muted">
            PDFs to search
          </h2>
          {ready.length > 1 && (
            <button
              type="button"
              onClick={props.onToggleAll}
              className="rounded-md px-1.5 py-1 text-sm font-semibold text-pen hover:bg-pen-soft"
            >
              {allSelected ? 'Clear all' : 'Select all'}
            </button>
          )}
        </div>
        <ul className="min-h-0 overflow-y-auto">
          {docs.map((doc) => (
            <li key={doc.id} className="group flex items-start gap-1 rounded-md hover:bg-paper">
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 px-2 py-2">
                {doc.status === 'ready' ? (
                  <input
                    type="checkbox"
                    checked={!excluded.has(doc.id)}
                    onChange={() => props.onToggleDoc(doc.id)}
                    className="mt-1 size-4 shrink-0 accent-pen"
                  />
                ) : doc.status === 'processing' ? (
                  <LoaderCircle size={16} className="mt-1 shrink-0 animate-spin text-pen" />
                ) : (
                  <TriangleAlert size={16} className="mt-1 shrink-0 text-danger" />
                )}
                <span className="min-w-0">
                  <span className="block truncate" title={doc.filename}>
                    {doc.filename}
                  </span>
                  <span className={`block text-sm ${doc.status === 'failed' ? 'text-danger' : 'text-muted'}`}>
                    {describe(doc)}
                  </span>
                </span>
              </label>
              <button
                type="button"
                onClick={() => props.onDeleteDoc(doc)}
                aria-label={`Delete ${doc.filename}`}
                className={`${deleteButton} mt-1.5 mr-1`}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
        <input
          ref={picker}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            props.onUpload([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => picker.current?.click()}
          className={`mt-2 flex w-full shrink-0 items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-2 font-semibold text-pen disabled:opacity-60 ${dragging ? 'border-pen bg-pen-soft' : 'border-muted/50 hover:border-pen'}`}
        >
          <FileUp size={18} />
          {uploading ? 'Uploading...' : dragging ? 'Drop to upload' : 'Upload PDFs'}
        </button>
      </section>
    </aside>
  )
}
