import { Menu, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from './api'
import type { ChatSummary, Doc, Length, Message, Source } from './api'
import Answer from './components/Answer'
import Composer from './components/Composer'
import Sidebar from './components/Sidebar'
import SourcePanel from './components/SourcePanel'

const STARTERS = ['What topics are covered in my notes?', 'Summarise my notes for quick revision']

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Try again.')

/** Only the sources the answer actually cites. */
function citedSources({ content, sources }: Message) {
  const cited = new Set([...content.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))
  return sources.filter((s) => cited.has(s.n))
}

export default function App() {
  const [docs, setDocs] = useState<Doc[]>([])
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [chatId, setChatId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [source, setSource] = useState<Source | null>(null)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const running = useRef<AbortController | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const following = useRef(true)

  const report = useCallback((error: unknown) => setNotice(errorText(error)), [])
  const refreshDocs = useCallback(() => api.listDocuments().then(setDocs).catch(report), [report])
  const refreshChats = useCallback(() => api.listChats().then(setChats).catch(report), [report])

  useEffect(() => {
    refreshDocs()
    refreshChats()
  }, [refreshDocs, refreshChats])

  // Poll while any PDF is still being read.
  useEffect(() => {
    if (!docs.some((d) => d.status === 'processing')) return
    const timer = setTimeout(refreshDocs, 1500)
    return () => clearTimeout(timer)
  }, [docs, refreshDocs])

  // Follow the answer as it streams, unless the reader has scrolled up.
  useEffect(() => {
    const el = scroller.current
    if (el && following.current) el.scrollTop = el.scrollHeight
  }, [messages])

  const ready = docs.filter((d) => d.status === 'ready')
  const selected = ready.filter((d) => !excluded.has(d.id))

  async function upload(files: File[]) {
    if (!files.length) return
    setUploading(true)
    setNotice('')
    const problems: string[] = []
    for (const file of files) {
      try {
        await api.uploadDocument(file)
      } catch (error) {
        problems.push(`${file.name}: ${errorText(error)}`)
      }
      await refreshDocs()
    }
    if (problems.length) setNotice(problems.join(' '))
    setUploading(false)
  }

  function stop() {
    running.current?.abort()
    running.current = null
    setBusy(false)
  }

  function newChat() {
    stop()
    setChatId(null)
    setMessages([])
    setSource(null)
    setMenuOpen(false)
  }

  async function openChat(id: string) {
    stop()
    setMenuOpen(false)
    try {
      const chat = await api.getChat(id)
      following.current = true
      setChatId(chat.id)
      setMessages(chat.messages)
      setSource(null)
    } catch (error) {
      report(error)
    }
  }

  async function removeDoc(doc: Doc) {
    if (!confirm(`Delete ${doc.filename} from your library?`)) return
    await api.deleteDocument(doc.id).catch(report)
    refreshDocs()
  }

  async function removeChat(chat: ChatSummary) {
    if (!confirm(`Delete the chat "${chat.title}"?`)) return
    await api.deleteChat(chat.id).catch(report)
    if (chat.id === chatId) newChat()
    refreshChats()
  }

  async function send(message: string, length: Length) {
    const controller = new AbortController()
    running.current = controller
    following.current = true
    setBusy(true)
    setNotice('')
    setMessages((m) => [
      ...m,
      { role: 'user', content: message, sources: [] },
      { role: 'assistant', content: '', sources: [] },
    ])
    const change = (fn: (last: Message) => Partial<Message>) => {
      if (controller.signal.aborted) return
      setMessages((m) => [...m.slice(0, -1), { ...m[m.length - 1], ...fn(m[m.length - 1]) }])
    }

    try {
      const body = {
        message,
        length,
        chat_id: chatId,
        document_ids: selected.length === ready.length ? null : selected.map((d) => d.id),
      }
      for await (const event of api.askQuestion(body, controller.signal)) {
        if (controller.signal.aborted) break
        if (event.type === 'chat') {
          setChatId(event.id)
          refreshChats()
        } else if (event.type === 'sources') change(() => ({ sources: event.sources }))
        else if (event.type === 'token') change((last) => ({ content: last.content + event.text }))
        else if (event.type === 'error') change(() => ({ error: event.message }))
      }
    } catch (error) {
      change(() => ({ error: errorText(error) }))
    } finally {
      if (running.current === controller) {
        running.current = null
        setBusy(false)
      }
    }
  }

  const chatTitle = chats.find((c) => c.id === chatId)?.title

  const placeholder = !ready.length
    ? 'Upload a PDF to start asking'
    : !selected.length
      ? 'Tick at least one PDF to search'
      : 'Ask a question about your notes'

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar
        docs={docs}
        excluded={excluded}
        chats={chats}
        chatId={chatId}
        uploading={uploading}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onUpload={upload}
        onToggleDoc={(id) =>
          setExcluded((old) => {
            const next = new Set(old)
            if (!next.delete(id)) next.add(id)
            return next
          })
        }
        onToggleAll={() => setExcluded(selected.length === ready.length ? new Set(ready.map((d) => d.id)) : new Set())}
        onDeleteDoc={removeDoc}
        onNewChat={newChat}
        onOpenChat={openChat}
        onDeleteChat={removeChat}
      />
      {menuOpen && <div className="fixed inset-0 z-20 bg-black/40 md:hidden" onClick={() => setMenuOpen(false)} />}

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-2 border-b border-line px-2 md:px-5">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            className="rounded-md p-2 md:hidden"
          >
            <Menu size={20} />
          </button>
          <p className="min-w-0 flex-1 truncate font-bold" title={chatTitle}>
            {chatTitle ?? (
              <>
                <span className="md:hidden">Rag-chatBot</span>
                <span className="hidden md:inline">New chat</span>
              </>
            )}
          </p>
          {ready.length > 0 && (
            <p className="shrink-0 pr-2 text-sm text-muted md:pr-0">
              {selected.length} of {ready.length} PDFs<span className="hidden sm:inline"> selected</span>
            </p>
          )}
        </header>

        {notice && (
          <div role="alert" className="flex items-start gap-3 border-b border-line bg-desk px-4 py-2.5 text-danger">
            <p className="flex-1">{notice}</p>
            <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message" className="p-1">
              <X size={16} />
            </button>
          </div>
        )}

        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget
            following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          }}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          {messages.length === 0 ? (
            <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center px-5 py-10">
              <h1 className="text-3xl leading-tight font-bold tracking-tight sm:text-4xl">
                Ask your notes.
                <br />
                <span className="bg-marker px-1.5 text-marker-ink">See the page</span> it came from.
              </h1>
              <p className="mt-4 max-w-prose text-lg text-muted">
                {ready.length
                  ? 'Answers come only from the PDFs you have ticked, with a numbered link to each page used.'
                  : 'Upload lecture notes or question papers as PDFs. Scanned pages work too.'}
              </p>
              {selected.length > 0 && (
                <ul className="mt-8 divide-y divide-line border-y border-line">
                  {STARTERS.map((question) => (
                    <li key={question}>
                      <button
                        type="button"
                        onClick={() => send(question, 'auto')}
                        className="w-full py-3 text-left font-semibold text-pen hover:underline"
                      >
                        {question}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-3xl px-5 py-8">
              {messages.map((message, i) =>
                message.role === 'user' ? (
                  <h2
                    key={i}
                    className="mt-10 mb-5 ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-pen-soft px-4 py-2.5 text-[1.0625rem] leading-relaxed whitespace-pre-line wrap-anywhere first:mt-0"
                  >
                    {message.content}
                  </h2>
                ) : (
                  <article key={i} aria-busy={busy && i === messages.length - 1}>
                    {message.content ? (
                      <Answer content={message.content} sources={message.sources} onOpenSource={setSource} />
                    ) : busy && i === messages.length - 1 ? (
                      <p className="animate-pulse text-muted">
                        {message.sources.length ? 'Writing the answer...' : 'Searching your notes...'}
                      </p>
                    ) : (
                      !message.error && <p className="text-muted">Stopped before an answer was written.</p>
                    )}
                    {message.error && (
                      <p role="alert" className="mt-3 text-danger">
                        {message.error}
                      </p>
                    )}
                    {!(busy && i === messages.length - 1) && citedSources(message).length > 0 && (
                      <div className="mt-6 border-t border-line pt-3">
                        <h3 className="mb-2 text-sm font-semibold text-muted">Sources</h3>
                        <ul className="flex flex-wrap gap-2">
                          {citedSources(message).map((s) => (
                            <li key={s.n}>
                              <button
                                type="button"
                                onClick={() => setSource(s)}
                                className={`flex items-center gap-2 rounded-md border px-2 py-1 text-sm hover:border-pen ${s === source ? 'border-pen' : 'border-line'}`}
                              >
                                <span className="min-w-5 rounded-[3px] bg-marker px-1 font-bold text-marker-ink">
                                  {s.n}
                                </span>
                                {s.filename}, p. {s.page}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </article>
                ),
              )}
            </div>
          )}
        </div>

        <div className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-5 sm:pb-5">
          <Composer disabled={!selected.length} busy={busy} placeholder={placeholder} onSend={send} onStop={stop} />
        </div>
      </main>

      {source && (
        <SourcePanel
          key={`${source.document_id}-${source.page}-${source.n}`}
          source={source}
          onClose={() => setSource(null)}
        />
      )}
    </div>
  )
}
