import type { Link, Root, Text } from 'mdast'
import { memo } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { SKIP, visit } from 'unist-util-visit'
import type { Source } from '../api'

const CITE = '#cite-'

/** Turns [1] in prose into citation links. Code is left alone, so `list[1]` stays as written. */
function remarkCitations() {
  return (tree: Root) => {
    visit(tree, 'text', (node, index, parent) => {
      if (!parent || index === undefined || parent.type === 'link') return
      const parts = node.value.split(/\[(\d+)\]/)
      if (parts.length === 1) return
      const nodes = parts.map((value, i): Text | Link =>
        i % 2 === 0
          ? { type: 'text', value }
          : { type: 'link', url: CITE + value, children: [{ type: 'text', value }] },
      )
      parent.children.splice(index, 1, ...nodes)
      return [SKIP, index + nodes.length]
    })
  }
}

interface Props {
  content: string
  sources: Source[]
  onOpenSource: (source: Source) => void
}

export default memo(function Answer({ content, sources, onOpenSource }: Props) {
  return (
    <div className="answer">
      <Markdown
        remarkPlugins={[remarkGfm, remarkCitations]}
        components={{
          a({ href, children }) {
            if (!href?.startsWith(CITE)) {
              return (
                <a href={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              )
            }
            const source = sources.find((s) => s.n === Number(href.slice(CITE.length)))
            if (!source) return null
            return (
              <button
                type="button"
                onClick={() => onOpenSource(source)}
                title={`${source.filename}, page ${source.page}`}
                aria-label={`Source ${source.n}: ${source.filename}, page ${source.page}`}
                className="mx-0.5 inline-block min-w-5 rounded-[3px] bg-marker px-1 text-center align-[0.1em] text-[0.8125rem] leading-5 font-bold text-marker-ink hover:brightness-95"
              >
                {source.n}
              </button>
            )
          },
          table: ({ children }) => (
            <div className="table-scroll">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {content}
      </Markdown>
    </div>
  )
})
