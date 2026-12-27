import { ExternalLink, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { fileUrl, pageImageUrl, type Source } from '../api'

export default function SourcePanel({ source, onClose }: { source: Source; onClose: () => void }) {
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <aside
      aria-label="Source"
      className="fixed inset-0 z-40 flex flex-col border-l border-line bg-desk lg:static lg:w-[26rem] lg:shrink-0 xl:w-[32rem]"
    >
      <header className="flex h-16 shrink-0 items-center gap-2 border-b border-line pr-2 pl-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-bold">{source.filename}</h2>
          <p className="text-sm text-muted">Page {source.page}</p>
        </div>
        {!missing && (
          <a
            href={fileUrl(source.document_id, source.page)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-semibold text-pen hover:bg-pen-soft"
          >
            Open PDF <ExternalLink size={15} />
          </a>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close source"
          className="rounded-md p-2 text-muted hover:text-ink"
        >
          <X size={18} />
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {missing ? (
          <p className="text-muted">This PDF is no longer in your library. The passage used is below.</p>
        ) : (
          <img
            src={pageImageUrl(source.document_id, source.page)}
            alt={`Page ${source.page} of ${source.filename}`}
            onError={() => setMissing(true)}
            className="min-h-64 w-full rounded border border-line bg-white"
          />
        )}
        <section>
          <h3 className="mb-2 text-sm font-semibold text-muted">Passage used for the answer</h3>
          <p className="border-l-4 border-marker pl-3 whitespace-pre-line wrap-anywhere">{source.text}</p>
        </section>
      </div>
    </aside>
  )
}
