import os
import tempfile
from pathlib import Path

# Must be set before the app is imported, so tests never touch real data or call Groq.
_tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ.update(
    DATA_DIR=_tmp.name,
    FRONTEND_DIST=str(Path(_tmp.name) / "no-frontend"),
    DATABASE_URL="",
    QDRANT_URL="",
    GROQ_API_KEY="test",
)

import re
import zlib

import pymupdf
import pytest
from fastapi.testclient import TestClient
from qdrant_client import QdrantClient, models

from app import db, llm, main, search

WORD = re.compile(r"\w+")


class FakeEmbedder:
    """Bag-of-words vectors: fast, offline and predictable."""

    size = 256

    def _vectors(self, text):
        dense = [0.01] * self.size
        for word in WORD.findall(text.lower()):
            dense[zlib.crc32(word.encode()) % self.size] += 1.0
        indices = [i for i, v in enumerate(dense) if v > 0.5]
        return dense, models.SparseVector(indices=indices, values=[1.0] * len(indices))

    def embed_texts(self, texts):
        return [self._vectors(t) for t in texts]

    def embed_query(self, query):
        return self._vectors(query)

    def rerank(self, query, texts):
        wanted = set(WORD.findall(query.lower()))
        return [float(len(wanted & set(WORD.findall(t.lower())))) for t in texts]


def make_pdf(*pages: str) -> bytes:
    with pymupdf.open() as pdf:
        for text in pages:
            pdf.new_page().insert_text((72, 72), text)
        return pdf.tobytes()


@pytest.fixture
def index():
    return search.SearchIndex(QdrantClient(":memory:"), FakeEmbedder())


@pytest.fixture
def client(index, monkeypatch):
    calls = []

    async def plan(question, history):
        calls.append({"question": question, "history": history})
        return llm.Plan(question)

    async def stream_answer(question, history, sources, length):
        yield "A process is a program "
        yield "in execution [1]."

    monkeypatch.setattr(main, "get_index", lambda: index)
    monkeypatch.setattr(llm, "plan", plan)
    monkeypatch.setattr(llm, "stream_answer", stream_answer)
    with TestClient(main.app) as test_client:
        test_client.planner_calls = calls
        yield test_client
    db.Base.metadata.drop_all(db.engine)
