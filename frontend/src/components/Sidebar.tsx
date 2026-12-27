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
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <span className="text-xl font-bold tracking-tight">
          notes<span className="text-pen">.chat</span>
        </span>
        <div className="flex">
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
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <section aria-labelledby="notes-heading">
          <h2 id="notes-heading" className="px-2 pt-2 pb-1 text-sm font-semibold text-muted">
            Notes to search
          </h2>
          <ul>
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
            className={`mx-2 mt-2 flex w-[calc(100%-1rem)] items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-3 font-semibold text-pen disabled:opacity-60 ${dragging ? 'border-pen bg-pen-soft' : 'border-muted/50 hover:border-pen'}`}
          >
            <FileUp size={18} />
            {uploading ? 'Uploading...' : dragging ? 'Drop to upload' : 'Upload PDFs'}
          </button>
        </section>

        <section aria-labelledby="chats-heading" className="mt-6">
          <div className="flex items-center justify-between px-2 pb-1">
            <h2 id="chats-heading" className="text-sm font-semibold text-muted">
              Chats
            </h2>
            <button
              type="button"
              onClick={props.onNewChat}
              className="flex items-center gap-1 rounded-md px-1.5 py-1 text-sm font-semibold text-pen hover:bg-pen-soft"
            >
              <Plus size={16} /> New chat
            </button>
          </div>
          {chats.length === 0 && <p className="px-2 py-1 text-sm text-muted">Your chats are saved here.</p>}
          <ul>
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
      </div>
    </aside>
  )
}
