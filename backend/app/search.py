"""Hybrid search over document chunks: dense + keyword vectors in Qdrant, then reranking."""

import threading
import uuid
from dataclasses import dataclass
from functools import lru_cache

from fastembed import SparseTextEmbedding, TextEmbedding
from fastembed.rerank.cross_encoder import TextCrossEncoder
from qdrant_client import QdrantClient, models

from .config import settings
from .ingest import Chunk

COLLECTION = "chunks"
BATCH = 64


@dataclass
class Hit:
    doc_id: str
    page: int
    text: str
    position: int


class Embedder:
    """Loads the three local models once and shares them between requests."""

    def __init__(self):
        cache = str(settings.data_dir / "models")
        self.dense = TextEmbedding(settings.dense_model, cache_dir=cache)
        self.sparse = SparseTextEmbedding(settings.sparse_model, cache_dir=cache)
        self.reranker = TextCrossEncoder(settings.rerank_model, cache_dir=cache)
        self.size = len(self.embed_query("size")[0])

    def embed_texts(self, texts: list[str]):
        dense = [v.tolist() for v in self.dense.embed(texts)]
        sparse = [_sparse(v) for v in self.sparse.embed(texts)]
        return list(zip(dense, sparse))

    def embed_query(self, query: str):
        dense = next(iter(self.dense.query_embed(query))).tolist()
        return dense, _sparse(next(iter(self.sparse.query_embed(query))))

    def rerank(self, query: str, texts: list[str]) -> list[float]:
        return list(self.reranker.rerank(query, texts))


def _sparse(vector) -> models.SparseVector:
    return models.SparseVector(indices=vector.indices.tolist(), values=vector.values.tolist())


class SearchIndex:
    def __init__(self, client: QdrantClient, embedder):
        self.client = client
        self.embedder = embedder
        # Embedded Qdrant is not safe to use from several threads at once.
        self.lock = threading.Lock()
        if not client.collection_exists(COLLECTION):
            client.create_collection(
                COLLECTION,
                vectors_config={
                    "dense": models.VectorParams(size=embedder.size, distance=models.Distance.COSINE)
                },
                sparse_vectors_config={
                    "sparse": models.SparseVectorParams(modifier=models.Modifier.IDF)
                },
            )
            if settings.qdrant_url:  # payload indexes only exist on a real server
                client.create_payload_index(COLLECTION, "doc_id", models.PayloadSchemaType.KEYWORD)

    def add(self, doc_id: str, chunks: list[Chunk]) -> None:
        for start in range(0, len(chunks), BATCH):
            batch = chunks[start : start + BATCH]
            vectors = self.embedder.embed_texts([c.text for c in batch])
            points = [
                models.PointStruct(
                    id=str(uuid.uuid4()),
                    vector={"dense": dense, "sparse": sparse},
                    payload={
                        "doc_id": doc_id,
                        "page": chunk.page,
                        "text": chunk.text,
                        "position": start + offset,
                    },
                )
                for offset, (chunk, (dense, sparse)) in enumerate(zip(batch, vectors))
            ]
            with self.lock:
                self.client.upsert(COLLECTION, points, wait=True)

    def delete(self, doc_id: str) -> None:
        with self.lock:
            self.client.delete(
                COLLECTION, models.FilterSelector(filter=_only([doc_id])), wait=True
            )

    def search(self, query: str, doc_ids: list[str]) -> list[Hit]:
        """Best chunks for a specific question."""
        dense, sparse = self.embedder.embed_query(query)
        only = _only(doc_ids)
        with self.lock:
            points = self.client.query_points(
                COLLECTION,
                prefetch=[
                    models.Prefetch(query=dense, using="dense", filter=only, limit=settings.candidates),
                    models.Prefetch(query=sparse, using="sparse", filter=only, limit=settings.candidates),
                ],
                query=models.FusionQuery(fusion=models.Fusion.RRF),
                limit=settings.candidates,
            ).points
        hits = [Hit(**p.payload) for p in points]
        if not hits:
            return []
        scores = self.embedder.rerank(query, [h.text for h in hits])
        ranked = sorted(zip(scores, hits), key=lambda pair: pair[0], reverse=True)
        return [hit for _, hit in ranked[: settings.top_k]]

    def overview(self, doc_ids: list[str]) -> list[Hit]:
        """Chunks spread evenly through the documents, for summaries and topic lists."""
        share = max(1, settings.overview_k // len(doc_ids))
        hits = []
        for doc_id in doc_ids[: settings.overview_k]:
            chunks = self._all_chunks(doc_id)
            count = min(share, len(chunks))
            hits += [chunks[i * len(chunks) // count] for i in range(count)]
        return hits

    def _all_chunks(self, doc_id: str) -> list[Hit]:
        hits, offset = [], None
        while True:
            with self.lock:
                points, offset = self.client.scroll(
                    COLLECTION, scroll_filter=_only([doc_id]), limit=256, offset=offset
                )
            hits += [Hit(**p.payload) for p in points]
            if offset is None:
                return sorted(hits, key=lambda h: h.position)


def _only(doc_ids: list[str]) -> models.Filter:
    return models.Filter(
        must=[models.FieldCondition(key="doc_id", match=models.MatchAny(any=doc_ids))]
    )


@lru_cache(maxsize=1)
def get_index() -> SearchIndex:
    if settings.qdrant_url:
        client = QdrantClient(url=settings.qdrant_url)
    else:
        client = QdrantClient(path=str(settings.data_dir / "qdrant"))
    return SearchIndex(client, Embedder())
