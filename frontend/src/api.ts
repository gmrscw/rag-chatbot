export interface Doc {
  id: string
  filename: string
  status: 'processing' | 'ready' | 'failed'
  error: string | null
  pages: number
  ocr_pages: number
  chunks: number
}

export interface Source {
  n: number
  document_id: string
  filename: string
  page: number
  text: string
}

export interface Message {
  role: 'user' | 'assistant'
  content: string
  sources: Source[]
  error?: string
}

export interface ChatSummary {
  id: string
  title: string
}

export type Length = 'auto' | '2' | '5' | '10'

export type ChatEvent =
  | { type: 'chat'; id: string; title: string }
  | { type: 'sources'; sources: Source[] }
  | { type: 'token'; text: string }
  | { type: 'done' }
  | { type: 'error'; message: string }

async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, init)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new Error('Could not reach the server. Check that it is running.')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(typeof body?.detail === 'string' ? body.detail : 'The request failed. Try again.')
  }
  return response
}

export const listDocuments = async (): Promise<Doc[]> => (await request('/documents')).json()
export const listChats = async (): Promise<ChatSummary[]> => (await request('/chats')).json()
export const getChat = async (id: string): Promise<ChatSummary & { messages: Message[] }> =>
  (await request(`/chats/${id}`)).json()
export const deleteDocument = (id: string) => request(`/documents/${id}`, { method: 'DELETE' })
export const deleteChat = (id: string) => request(`/chats/${id}`, { method: 'DELETE' })
export const fileUrl = (id: string, page: number) => `/api/documents/${id}/file#page=${page}`
export const pageImageUrl = (id: string, page: number) => `/api/documents/${id}/pages/${page}.png`

export async function uploadDocument(file: File): Promise<Doc> {
  const body = new FormData()
  body.append('file', file)
  return (await request('/documents', { method: 'POST', body })).json()
}

export async function* askQuestion(
  body: { message: string; chat_id: string | null; document_ids: string[] | null; length: Length },
  signal: AbortSignal,
): AsyncGenerator<ChatEvent> {
  const response = await request('/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) return
    buffer += value
    const events = buffer.split('\n\n')
    buffer = events.pop()!
    for (const event of events) yield JSON.parse(event.slice('data: '.length))
  }
}
