"""HTTP API, and the built React app when it exists."""

import asyncio
import hashlib
import json
import logging
from contextlib import asynccontextmanager
from pathlib import PurePath

import pymupdf
from fastapi import BackgroundTasks, FastAPI, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from . import llm
from .config import settings
from .db import Chat, Document, Message, Session, init_db, new_id, now
from .ingest import chunk_pages, read_pdf
from .search import get_index

log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    with Session.begin() as db:
        db.execute(
            update(Document)
            .where(Document.status == "processing")
            .values(status="failed", error="The server stopped while reading this file. Delete it and upload it again.")
        )
    await asyncio.to_thread(get_index)  # load models before the first request
    yield


app = FastAPI(title="Rag-chatBot", lifespan=lifespan)


# --- Documents ---------------------------------------------------------------


def document_json(doc: Document) -> dict:
    return {
        "id": doc.id,
        "filename": doc.filename,
        "status": doc.status,
        "error": doc.error,
        "pages": doc.pages,
        "ocr_pages": doc.ocr_pages,
        "chunks": doc.chunks,
    }


def process_document(doc_id: str) -> None:
    """Read, chunk and index one PDF. Runs in the background after an upload."""
    try:
        pages = read_pdf(settings.upload_dir / f"{doc_id}.pdf")
        chunks = chunk_pages(pages)
        if not chunks:
            raise ValueError("No readable text was found in this PDF.")
        get_index().add(doc_id, chunks)
        result = {
            "status": "ready",
            "pages": len(pages),
            "ocr_pages": sum(p.ocr for p in pages),
            "chunks": len(chunks),
        }
    except ValueError as error:
        result = {"status": "failed", "error": str(error)}
    except Exception:
        log.exception("Could not process document %s", doc_id)
        result = {"status": "failed", "error": "This PDF could not be read. It may be damaged."}

    with Session.begin() as db:
        updated = db.execute(update(Document).where(Document.id == doc_id).values(**result)).rowcount
    if not updated or result["status"] == "failed":
        get_index().delete(doc_id)  # deleted mid-way, or only partly indexed


@app.get("/api/documents")
def list_documents():
    with Session() as db:
        return [document_json(d) for d in db.scalars(select(Document).order_by(Document.created_at))]


@app.post("/api/documents", status_code=201)
def upload_document(file: UploadFile, background: BackgroundTasks):
    limit = settings.max_upload_mb * 1024 * 1024
    content = file.file.read(limit + 1)
    if len(content) > limit:
        raise HTTPException(413, f"This file is larger than {settings.max_upload_mb} MB.")
    if b"%PDF-" not in content[:1024]:
        raise HTTPException(400, "This is not a PDF file.")

    # Browsers may send a path; the name is only displayed, never used on disk.
    filename = PurePath((file.filename or "").replace("\\", "/")).name[:255] or "Untitled.pdf"
    doc = Document(id=new_id(), filename=filename, sha256=hashlib.sha256(content).hexdigest(), status="processing")
    try:
        with Session.begin() as db:
            db.add(doc)
    except IntegrityError:
        with Session() as db:
            existing = db.scalar(select(Document).where(Document.sha256 == doc.sha256))
        name = existing.filename if existing else filename
        raise HTTPException(409, f"This file is already in your library as {name}.") from None

    (settings.upload_dir / f"{doc.id}.pdf").write_bytes(content)
    background.add_task(process_document, doc.id)
    return document_json(doc)


@app.delete("/api/documents/{doc_id}", status_code=204)
def delete_document(doc_id: str):
    with Session.begin() as db:
        doc = db.get(Document, doc_id)
        if doc is None:
            raise HTTPException(404, "Document not found.")
        db.delete(doc)
    get_index().delete(doc_id)
    try:
        (settings.upload_dir / f"{doc_id}.pdf").unlink(missing_ok=True)
    except PermissionError:  # Windows: the file is still being read
        log.warning("Could not remove the file for deleted document %s", doc_id)


@app.get("/api/documents/{doc_id}/file")
def document_file(doc_id: str):
    with Session() as db:
        doc = db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(404, "Document not found.")
    return FileResponse(
        settings.upload_dir / f"{doc.id}.pdf",
        media_type="application/pdf",
        filename=doc.filename,
        content_disposition_type="inline",
    )


@app.get("/api/documents/{doc_id}/pages/{number}.png")
def document_page(doc_id: str, number: int):
    """One page as an image, so the source panel looks the same in every browser."""
    with Session() as db:
        if db.get(Document, doc_id) is None:
            raise HTTPException(404, "Document not found.")
    with pymupdf.open(settings.upload_dir / f"{doc_id}.pdf") as pdf:
        if not 1 <= number <= len(pdf):
            raise HTTPException(404, "Page not found.")
        image = pdf[number - 1].get_pixmap(dpi=130).tobytes("png")
    return StreamingResponse(
        iter([image]), media_type="image/png", headers={"Cache-Control": "private, max-age=86400"}
    )


# --- Chats -------------------------------------------------------------------


@app.get("/api/chats")
def list_chats():
    with Session() as db:
        chats = db.scalars(select(Chat).order_by(Chat.updated_at.desc()).limit(100))
        return [{"id": c.id, "title": c.title} for c in chats]


@app.get("/api/chats/{chat_id}")
def get_chat(chat_id: str):
    with Session() as db:
        chat = db.get(Chat, chat_id)
        if chat is None:
            raise HTTPException(404, "Chat not found.")
        return {
            "id": chat.id,
            "title": chat.title,
            "messages": [
                {"id": m.id, "role": m.role, "content": m.content, "sources": m.sources}
                for m in chat.messages
            ],
        }


@app.delete("/api/chats/{chat_id}", status_code=204)
def delete_chat(chat_id: str):
    with Session.begin() as db:
        chat = db.get(Chat, chat_id)
        if chat is None:
            raise HTTPException(404, "Chat not found.")
        db.delete(chat)


class Ask(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    chat_id: str | None = None
    document_ids: list[str] | None = None  # None = search every document
    length: llm.Length = "auto"


def event(kind: str, **data) -> str:
    return f"data: {json.dumps({'type': kind, **data})}\n\n"


def find_sources(plan: llm.Plan, names: dict[str, str]) -> list[dict]:
    index = get_index()
    doc_ids = list(names)
    hits = index.overview(doc_ids) if plan.overview else index.search(plan.query, doc_ids)
    return [
        {"n": n, "document_id": h.doc_id, "filename": names[h.doc_id], "page": h.page, "text": h.text}
        for n, h in enumerate(hits, start=1)
    ]


def start_turn(ask: Ask, question: str) -> tuple[str, str, list[dict]]:
    """Save the question and return the chat id, its title and the earlier messages."""
    with Session.begin() as db:
        if ask.chat_id:
            chat = db.get(Chat, ask.chat_id)
            if chat is None:
                raise HTTPException(404, "Chat not found.")
        else:
            title = question if len(question) <= 60 else question[:57].rstrip() + "..."
            chat = Chat(id=new_id(), title=title)
            db.add(chat)
        history = [{"role": m.role, "content": m.content} for m in chat.messages]
        chat.messages.append(Message(role="user", content=question))
        chat.updated_at = now()
        return chat.id, chat.title, history


def save_answer(chat_id: str, answer: str, sources: list[dict]) -> None:
    with Session.begin() as db:
        if db.get(Chat, chat_id):  # the chat may have been deleted meanwhile
            db.add(Message(chat_id=chat_id, role="assistant", content=answer, sources=sources))


@app.post("/api/chat")
def chat(ask: Ask):
    question = ask.message.strip()
    if not question:
        raise HTTPException(400, "Type a question first.")
    with Session() as db:
        query = select(Document).where(Document.status == "ready").order_by(Document.created_at)
        if ask.document_ids is not None:
            query = query.where(Document.id.in_(ask.document_ids))
        names = {d.id: d.filename for d in db.scalars(query)}
    if not names:
        raise HTTPException(400, "Upload a PDF, or select at least one, before asking a question.")

    chat_id, title, history = start_turn(ask, question)

    async def events():
        answer, sources = "", []
        try:
            yield event("chat", id=chat_id, title=title)
            plan = await llm.plan(question, history)
            sources = await asyncio.to_thread(find_sources, plan, names)
            yield event("sources", sources=sources)
            async for text in llm.stream_answer(question, history, sources, ask.length):
                answer += text
                yield event("token", text=text)
            yield event("done")
        except llm.LLMError as error:
            yield event("error", message=str(error))
        except Exception:
            log.exception("Answering failed")
            yield event("error", message="Something went wrong while answering. Try again.")
        finally:
            # Also runs when the user presses Stop, so a partial answer is kept.
            if answer:
                save_answer(chat_id, answer, sources)

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})


# --- Frontend ----------------------------------------------------------------

if settings.frontend_dist.is_dir():
    from fastapi.staticfiles import StaticFiles

    app.mount("/", StaticFiles(directory=settings.frontend_dist, html=True), name="frontend")
